use super::rules::evaluate_rules;
use super::schema;
use super::types::Config;
use shopify_function::prelude::*;
use shopify_function::Result;

#[shopify_function]
fn cart_lines_discounts_generate_run(
    input: schema::cart_lines_discounts_generate_run::Input,
) -> Result<schema::CartLinesDiscountsGenerateRunResult> {
    let config_value = input.discount().metafield().map(|m| m.value());

    let config: Config = match config_value {
        Some(v) => serde_json::from_str(v).map_err(|e| e.to_string())?,
        None => {
            return Ok(schema::CartLinesDiscountsGenerateRunResult { operations: vec![] });
        }
    };

    if !config.enabled {
        return Ok(schema::CartLinesDiscountsGenerateRunResult { operations: vec![] });
    }

    let candidates = evaluate_rules(input.cart().lines(), &config);

    if candidates.is_empty() {
        return Ok(schema::CartLinesDiscountsGenerateRunResult { operations: vec![] });
    }

    let strategy = match config.discount_application_strategy.as_deref() {
        Some("ALL") => schema::ProductDiscountSelectionStrategy::All,
        Some("MAXIMUM") => schema::ProductDiscountSelectionStrategy::Maximum,
        _ => schema::ProductDiscountSelectionStrategy::First,
    };

    Ok(schema::CartLinesDiscountsGenerateRunResult {
        operations: vec![schema::CartOperation::ProductDiscountsAdd(
            schema::ProductDiscountsAddOperation {
                selection_strategy: strategy,
                candidates,
            },
        )],
    })
}
