# BXGY Manager — Shopify App

A Shopify embedded app for creating and managing **Buy X Get Y** discount campaigns. Merchants define rules with buy-thresholds and reward tiers; a Shopify Function (Rust/WASM) evaluates the cart at checkout and applies discounts in real time.

## How it works

1. **Merchant creates a BXGY rule** in the embedded admin UI
2. Rule is stored as a Shopify **metaobject** (`bxgy_rule` type)
3. At checkout, the **Shopify Function** (compiled to WASM) reads the metaobject config, evaluates the cart, and returns discount lines to the checkout engine
4. Webhooks keep the app in sync when metaobjects are created, updated, or deleted

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + React Router 7 (file-based routing) |
| Backend | Node.js (React Router SSR) |
| Shopify integration | `@shopify/shopify-app-react-router`, App Bridge, Admin GraphQL API |
| Discount logic | Shopify Function — Rust compiled to WASM |
| Session storage | SQLite + Prisma (OAuth sessions only) |
| Business data | Shopify metaobjects (no custom DB tables) |
| Build | Vite, TypeScript, ESLint |

## Project structure

```
app/
  routes/
    app._index.tsx          # Discount list
    app.discounts.new.tsx   # Create discount form
    app.discounts.$id.tsx   # Edit/view discount
    webhooks.*.tsx          # Webhook handlers
  utils/
    discount-config.server.ts   # GraphQL mutations, config serialization
    discount-functions.server.ts
shopify.app.toml            # Scopes, webhooks, extension config
extensions/bxgy/
  src/
    cart_lines_discounts_generate_run.rs  # Function entrypoint
    rules.rs                              # Rule evaluation engine
    types.rs                              # Rule/condition data structures
prisma/schema.prisma        # Session table only
```

## Local development

### Prerequisites

- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli/getting-started)
- [Rust toolchain](https://rustup.rs/) (for the WASM extension)
- Node.js 18+

### Setup

```shell
npm install
npm run setup        # creates the local SQLite DB via Prisma
```

### Run

```shell
shopify app dev
```

Press `P` to open the app URL. Install to a dev store to begin.

### Build the Rust extension

```shell
cd extensions/bxgy
shopify app function schema   # regenerate types from live schema
cargo build --release --target wasm32-wasip1
```

## Deployment

```shell
npm run build
shopify app deploy
```

Required environment variables:

| Variable | Description |
|---|---|
| `SHOPIFY_API_KEY` | App API key |
| `SHOPIFY_API_SECRET` | App API secret |
| `SCOPES` | `read_metaobjects,write_metaobjects,read_discounts,write_discounts` |
| `DATABASE_URL` | Prisma DB connection string |
| `NODE_ENV` | Set to `production` for prod deploys |

See [Shopify deployment docs](https://shopify.dev/docs/apps/launch/deployment) for hosting options (Google Cloud Run, Fly.io, Render).

## Architecture notes

- **Metaobject-driven config** — all business logic lives in Shopify, not a custom DB. SQLite only stores OAuth sessions.
- **App-specific webhooks** — declared in `shopify.app.toml`, not dynamically registered. Shopify syncs them on every `deploy`.
- **Embedded app** — runs in the Shopify admin iframe; use `Link` from `react-router` and `redirect` from `authenticate.admin` (not from react-router) to avoid iframe session issues.

## Troubleshooting

**`The table main.Session does not exist`** — Run `npm run setup` to create the Prisma DB.

**Webhook HMAC failures** — Use app-specific webhooks in `shopify.app.toml`, not admin-created ones.

**Rust type errors after API version bump** — Run `shopify app function schema` in `extensions/bxgy/` to regenerate types. Never guess type paths from memory.
