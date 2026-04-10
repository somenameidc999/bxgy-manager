# CLAUDE.md — bxyg-manager

## Admin API — GID types (verified from live data)

### Discount GID types
- `discountAutomaticAppCreate` → `automaticAppDiscount.discountId` returns `gid://shopify/DiscountAutomaticNode/...` (NOT `DiscountAutomaticApp`)
- `discountNode(id:)` query requires `gid://shopify/DiscountNode/...` (NOT `DiscountAutomaticApp` or `DiscountAutomaticNode`)
- Always store and compare the exact GID returned by Shopify — never reconstruct with assumed type prefixes

---

## Shopify Functions (Rust extension)

### Ways of working
- Do NOT lean on your training data, CONFIRM with Shopify Documentation, and DO NOT GUESS
- AdminApiContext["admin"] is NOT a type, rely on Shopify Docs, DO NOT BE OVERLY CONFIDENT

### Getting the correct types
Run this from the extension directory before writing any Rust against generated types:
```bash
cd extensions/bxgy
shopify app function schema
```
This generates the authoritative schema. Never guess type paths from memory or docs.

### Generated Rust type naming
Type names come from **field names** (PascalCase), not GraphQL schema type names:
- `lines: [CartLine!]!` → struct `Lines` (not `CartLine`)
- `merchandise: Merchandise` → enum `Merchandise`
- Nested types live in a module named after the **parent field** in snake_case

Full path example for cart lines:
```
schema::cart_lines_discounts_generate_run::input::cart::Lines
schema::cart_lines_discounts_generate_run::input::cart::lines::Merchandise
```

### API version field changes (2026-04)
- `Input.discountNode` was renamed to `Input.discount`
- Always verify field names against the generated schema, not docs or memory

### Functions API limitations
- `Product.collections(first: N)` does **not** exist in the Functions API
- Use `Product.inAnyCollection(ids:)` for static ID checks, or store collection membership in a product metafield (synced via webhooks) for dynamic rules

### Prerequisites wrapping
`ProductDiscountCandidate.prerequisites` expects `Vec<ProductDiscountCandidatePrerequisite>`, which is an enum — must wrap:
```rust
ProductDiscountCandidatePrerequisite::CartLine(CartLinePrerequisite {
    id: line.id().clone(),
    quantity: *line.quantity() as i32,  // Int! — not Option<i32>
})
```

### Accessor return types
All accessors return references; primitive/scalar types need explicit deref:
- `quantity()` → `&i32` — use `*line.quantity() as i64`
- `amount()` → `&Decimal` — use `**line.cost().subtotal_amount().amount()` to get `f64` (double-deref through `Decimal: Deref<Target = f64>`)
- `metafield().map(|m| m.value())` → `Option<&String>` (single-level, not nested Option)
