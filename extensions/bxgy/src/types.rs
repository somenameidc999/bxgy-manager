use serde::Deserialize;

#[derive(Deserialize, Debug)]
pub struct Config {
    pub enabled: bool,
    pub discount_application_strategy: Option<String>,
    pub rules: Vec<Rule>,
}

#[derive(Deserialize, Debug)]
pub struct Rule {
    pub id: String,
    pub rule_type: String,
    pub enabled: bool,
    pub prerequisite_collections: Option<Vec<String>>,
    pub prerequisite_min_quantity: Option<i64>,
    pub prerequisite_variants: Option<Vec<String>>,
    pub target_collections: Option<Vec<String>>,
    pub target_variants: Option<Vec<String>>,
    pub discount_type: Option<String>,
    pub discount_value: Option<f64>,
    pub tiers_json: Option<Vec<Tier>>,
    pub target_selection: Option<String>,
    pub priority: Option<i64>,
    pub prerequisite_product_ids: Option<Vec<String>>,
    pub target_product_ids: Option<Vec<String>>,
    pub target_quantity: Option<i64>,
    pub purchase_type: Option<String>,
}

#[derive(Deserialize, Debug)]
pub struct Tier {
    pub min_qty: i64,
    pub discount_pct: f64,
}
