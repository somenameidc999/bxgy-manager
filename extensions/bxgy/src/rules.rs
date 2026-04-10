use super::schema;
use super::types::{Config, Rule, Tier};
use shopify_function::prelude::*;
use serde_json;

// Type aliases derived from the generated query module structure.
// Names come from field names (snake_case → PascalCase), not schema type names.
// Path: schema::cart_lines_discounts_generate_run
//   ::input::Cart         (field "cart" of Input)
//   ::cart::Lines         (field "lines" of Cart — NOT CartLine)
//   ::lines::Merchandise  (field "merchandise" of Lines — NOT CartLineMerchandise)
//   ::lines::merchandise::ProductVariant  (inline fragment variant)
type Lines = schema::cart_lines_discounts_generate_run::input::cart::Lines;
type Merchandise = schema::cart_lines_discounts_generate_run::input::cart::lines::Merchandise;

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

pub fn evaluate_rules(
    lines: &[Lines],
    config: &Config,
) -> Vec<schema::ProductDiscountCandidate> {
    let mut enabled_rules: Vec<&Rule> = config.rules.iter().filter(|r| r.enabled).collect();
    enabled_rules.sort_by_key(|r| r.priority.unwrap_or(0));

    let mut candidates: Vec<schema::ProductDiscountCandidate> = vec![];

    for rule in enabled_rules {
        match rule.rule_type.as_str() {
            "mix_match_cheapest" => {
                if let Some(c) = eval_mix_match_cheapest(lines, rule) {
                    candidates.push(c);
                }
            }
            "cross_category" => {
                candidates.extend(eval_cross_category(lines, rule));
            }
            "tiered" => {
                candidates.extend(eval_tiered(lines, rule));
            }
            _ => {}
        }
    }

    candidates
}

// ---------------------------------------------------------------------------
// Rule handlers
// ---------------------------------------------------------------------------

fn eval_mix_match_cheapest(
    lines: &[Lines],
    rule: &Rule,
) -> Option<schema::ProductDiscountCandidate> {
    let min_qty = rule.prerequisite_min_quantity.unwrap_or(1);

    let prereq_matches: Vec<&Lines> = lines
        .iter()
        .filter(|l| line_matches_prereq(l, rule))
        .collect();

    let total_qty: i64 = prereq_matches.iter().map(|l: &&Lines| *l.quantity() as i64).sum();

    if total_qty < min_qty {
        return None;
    }

    // If explicit targets are configured, discount the cheapest among them.
    // Otherwise fall back to cheapest among prerequisites (classic "buy N get cheapest free").
    let has_targets = !rule.target_collections.as_deref().unwrap_or(&[]).is_empty()
        || !rule.target_product_ids.as_deref().unwrap_or(&[]).is_empty()
        || !rule.target_variants.as_deref().unwrap_or(&[]).is_empty();

    let mut sorted_targets: Vec<&Lines> = if has_targets {
        lines.iter().filter(|l| line_matches_target(l, rule)).collect()
    } else {
        prereq_matches.clone()
    };

    sorted_targets.sort_by(|a, b| {
        unit_price(a).partial_cmp(&unit_price(b)).unwrap_or(std::cmp::Ordering::Equal)
    });

    let target_line = sorted_targets.first()?;

    let prerequisites: Vec<schema::ProductDiscountCandidatePrerequisite> = if has_targets {
        // All prerequisite lines are prerequisites to the separately-specified target
        prereq_matches
            .iter()
            .map(|l: &&Lines| schema::ProductDiscountCandidatePrerequisite::CartLine(
                schema::CartLinePrerequisite {
                    id: l.id().clone(),
                    quantity: *l.quantity() as i32,
                }
            ))
            .collect()
    } else {
        // All prerequisite lines except the cheapest (which is the target)
        sorted_targets
            .iter()
            .skip(1)
            .copied()
            .map(|l: &Lines| schema::ProductDiscountCandidatePrerequisite::CartLine(
                schema::CartLinePrerequisite {
                    id: l.id().clone(),
                    quantity: *l.quantity() as i32,
                }
            ))
            .collect()
    };

    let value = build_discount_value(rule, target_line);

    Some(schema::ProductDiscountCandidate {
        targets: vec![schema::ProductDiscountCandidateTarget::CartLine(
            schema::CartLineTarget {
                id: target_line.id().clone(),
                quantity: rule.target_quantity.map(|q| q as i32),
            },
        )],
        prerequisites: if prerequisites.is_empty() {
            None
        } else {
            Some(prerequisites)
        },
        message: Some(format!("BXGY: {}", rule.id)),
        value,
        associated_discount_code: None,
    })
}

fn eval_cross_category(
    lines: &[Lines],
    rule: &Rule,
) -> Vec<schema::ProductDiscountCandidate> {
    let mut candidates = vec![];

    for prereq_line in lines.iter().filter(|l| line_matches_prereq(l, rule)) {
        for target_line in lines.iter().filter(|l| line_matches_target(l, rule)) {
            if prereq_line.id() == target_line.id() {
                continue;
            }

            let value = build_discount_value(rule, target_line);

            candidates.push(schema::ProductDiscountCandidate {
                targets: vec![schema::ProductDiscountCandidateTarget::CartLine(
                    schema::CartLineTarget {
                        id: target_line.id().clone(),
                        quantity: rule.target_quantity.map(|q| q as i32),
                    },
                )],
                prerequisites: Some(vec![schema::ProductDiscountCandidatePrerequisite::CartLine(
                    schema::CartLinePrerequisite {
                        id: prereq_line.id().clone(),
                        quantity: *prereq_line.quantity() as i32,
                    }
                )]),
                message: Some(format!("BXGY: {}", rule.id)),
                value,
                associated_discount_code: None,
            });
        }
    }

    candidates
}

fn eval_tiered(
    lines: &[Lines],
    rule: &Rule,
) -> Vec<schema::ProductDiscountCandidate> {
    let tiers = match rule.tiers_json.as_deref() {
        Some(t) if !t.is_empty() => t,
        _ => return vec![],
    };

    let total_qty: i64 = lines
        .iter()
        .filter(|l| line_matches_prereq(l, rule))
        .map(|l: &Lines| *l.quantity() as i64)
        .sum();

    let best_tier: Option<&Tier> = tiers
        .iter()
        .filter(|t| total_qty >= t.min_qty)
        .max_by_key(|t| t.min_qty);

    let tier = match best_tier {
        Some(t) => t,
        None => return vec![],
    };

    lines
        .iter()
        .filter(|l| line_matches_target(l, rule))
        .map(|target_line: &Lines| schema::ProductDiscountCandidate {
            targets: vec![schema::ProductDiscountCandidateTarget::CartLine(
                schema::CartLineTarget {
                    id: target_line.id().clone(),
                    quantity: rule.target_quantity.map(|q| q as i32),
                },
            )],
            prerequisites: None,
            message: Some(format!("BXGY tier {}%: {}", tier.discount_pct, rule.id)),
            value: build_percentage_value(tier.discount_pct),
            associated_discount_code: None,
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Helpers — collection / variant membership
// ---------------------------------------------------------------------------

fn line_in_collections(line: &Lines, collection_ids: &[String]) -> bool {
    if collection_ids.is_empty() {
        return false;
    }
    // `merchandise()` returns `&lines::Merchandise`; match ergonomics bind pv as
    // `&merchandise::ProductVariant`
    match line.merchandise() {
        Merchandise::ProductVariant(pv) => {
            // Collection membership is stored in the bxgy.collections metafield
            // on the product (a JSON array of collection GIDs), synced via webhooks.
            match pv.product().metafield().map(|m| m.value()) {
                Some(v) => {
                    let product_cols: Vec<String> =
                        serde_json::from_str(v).unwrap_or_default();
                    collection_ids.iter().any(|id| product_cols.contains(id))
                }
                None => false,
            }
        }
        _ => false,
    }
}

fn line_matches_products(line: &Lines, product_ids: &[String]) -> bool {
    if product_ids.is_empty() {
        return false;
    }
    match line.merchandise() {
        Merchandise::ProductVariant(pv) => product_ids.contains(pv.product().id()),
        _ => false,
    }
}

fn line_matches_prereq(line: &Lines, rule: &Rule) -> bool {
    let col_ids = rule.prerequisite_collections.as_deref().unwrap_or(&[]);
    let prod_ids = rule.prerequisite_product_ids.as_deref().unwrap_or(&[]);
    let var_ids = rule.prerequisite_variants.as_deref().unwrap_or(&[]);
    (line_in_collections(line, col_ids)
        || line_matches_products(line, prod_ids)
        || line_matches_variants(line, var_ids))
        && line_matches_purchase_type(line, rule.purchase_type.as_deref())
}

fn line_is_subscription(line: &Lines) -> bool {
    line.selling_plan_allocation().is_some()
}

fn line_matches_purchase_type(line: &Lines, purchase_type: Option<&str>) -> bool {
    match purchase_type {
        Some("ONE_TIME") => !line_is_subscription(line),
        Some("SUBSCRIPTION") => line_is_subscription(line),
        _ => true, // "BOTH" or None — no filter
    }
}

fn line_matches_target(line: &Lines, rule: &Rule) -> bool {
    let col_ids = rule.target_collections.as_deref().unwrap_or(&[]);
    let prod_ids = rule.target_product_ids.as_deref().unwrap_or(&[]);
    let var_ids = rule.target_variants.as_deref().unwrap_or(&[]);
    (line_in_collections(line, col_ids)
        || line_matches_products(line, prod_ids)
        || line_matches_variants(line, var_ids))
        && line_matches_purchase_type(line, rule.purchase_type.as_deref())
}

fn line_matches_variants(line: &Lines, variant_ids: &[String]) -> bool {
    if variant_ids.is_empty() {
        return false;
    }
    match line.merchandise() {
        Merchandise::ProductVariant(pv) => variant_ids.contains(pv.id()),
        _ => false,
    }
}

fn unit_price(line: &Lines) -> f64 {
    let subtotal: f64 = **line.cost().subtotal_amount().amount();
    let qty = *line.quantity() as f64;
    if qty > 0.0 {
        subtotal / qty
    } else {
        0.0
    }
}

// ---------------------------------------------------------------------------
// Value builders
// ---------------------------------------------------------------------------

fn build_percentage_value(pct: f64) -> schema::ProductDiscountCandidateValue {
    schema::ProductDiscountCandidateValue::Percentage(schema::Percentage {
        value: Decimal(pct),
    })
}

fn build_free_value() -> schema::ProductDiscountCandidateValue {
    build_percentage_value(100.0)
}

fn build_fixed_value(
    amount: f64,
    _currency: &str,
) -> schema::ProductDiscountCandidateValue {
    schema::ProductDiscountCandidateValue::FixedAmount(
        schema::ProductDiscountCandidateFixedAmount {
            amount: Decimal(amount),
            applies_to_each_item: Some(false),
        },
    )
}

fn build_discount_value(
    rule: &Rule,
    _line: &Lines,
) -> schema::ProductDiscountCandidateValue {
    match rule.discount_type.as_deref() {
        Some("percentage") => build_percentage_value(rule.discount_value.unwrap_or(0.0)),
        Some("fixed") => build_fixed_value(rule.discount_value.unwrap_or(0.0), ""),
        Some("free") | _ => build_free_value(),
    }
}
