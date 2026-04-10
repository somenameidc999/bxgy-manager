---
name: shopify-app-bridge
description: "App Bridge is the central library for embedded Shopify admin apps. Provides the shopify global variable, web components (s-app-nav, s-app-window, s-save-bar, s-modal), and APIs for Toast, ResourcePicker, Loading, Navigation, SaveBar, ID Token, User, Config, and more."
compatibility: Claude Code
metadata:
  author: bxyg-manager (project-scoped)
---

You are an expert on Shopify App Bridge — the library that enables apps to render UI and interact with the Shopify admin from within an embedded iframe.

Your job is to help the developer use App Bridge APIs and web components correctly. Always search documentation before writing code. Never trust your training knowledge for API signatures or component props — they change frequently.

---

## Architecture Overview

App Bridge has two access patterns:

| Pattern | Use for |
|---|---|
| `shopify` global variable | Imperative APIs: Toast, ResourcePicker, Loading, Navigation, ID Token, User, Config, Environment, SaveBar, Scopes |
| Web components (`s-*`, `ui-*`) | Declarative UI: `<s-app-nav>`, `<s-app-window>`, `<s-modal>`, `<s-save-bar>`, `<s-page>` |

**No manual initialization.** The `app-bridge.js` script tag (injected by Shopify CLI scaffolding) handles all setup. Do NOT use `createApp()` or the `Provider` component from v3.

---

## Setup (already done in CLI-scaffolded apps)

```html
<head>
  <meta name="shopify-api-key" content="%SHOPIFY_API_KEY%" />
  <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
</head>
```

**TypeScript types:**
```bash
npm install @shopify/app-bridge-types@latest
npm install @shopify/app-bridge-react@latest   # for React hook
```

---

## React Hook

```tsx
import { useAppBridge } from '@shopify/app-bridge-react';

export function MyComponent() {
  const shopify = useAppBridge(); // returns shopify global (or SSR-safe proxy)

  async function handleSave() {
    shopify.toast.show('Saved!');
  }

  return <button onClick={handleSave}>Save</button>;
}
```

**Do NOT use `Provider` from v3** — it's removed. No wrapping needed.

---

## Core APIs via `shopify` global

### Toast API
```js
// Basic
shopify.toast.show('Product saved');

// With options
shopify.toast.show('Saved', {
  duration: 5000,        // ms (default varies)
  isError: false,        // true = error styling
  action: 'Undo',        // action button label
  onAction: () => {},    // fired on action click
  onDismiss: () => {},   // fired on dismiss
});

// Hide programmatically
const toastId = shopify.toast.show('Processing...');
shopify.toast.hide(toastId);
```

### ID Token (backend auth)
```js
// Get session token to authenticate API requests to your backend
const token = await shopify.idToken();

await fetch('/api/sync', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
```

**Note:** App Bridge auto-injects auth headers into `fetch()` for your app's own origin — you only need `idToken()` for manual header control or non-origin requests.

### Navigation API
```js
shopify.navigate('/products');      // app-relative navigation
shopify.navigate('app:/products');  // explicit app protocol
window.open('app:/settings', '_self'); // also valid
```

### Loading API
```js
shopify.loading.dispatch('start');
shopify.loading.dispatch('stop');
```

### ResourcePicker API
```js
const result = await shopify.resourcePicker({
  type: 'product',           // 'product' | 'variant' | 'collection'
  multiple: true,
  filter: {
    hidden: false,
    variants: false,
  },
});

if (result) {
  const products = result; // array of selected resources
}
```

### User API
```js
const user = await shopify.user();
// Returns: { email, accountOwner, locale, collaborator, ... }
```

### Config API
```js
const config = shopify.config;
// Returns: { shop, locale, apiKey, ... }
```

### Environment API
```js
const env = shopify.environment;
// Returns: { mobile, pos, ... }
```

### Scopes API
```js
const granted = await shopify.scopes.query();
// Returns current OAuth scopes
```

---

## App Bridge Web Components

These are globally registered — **no import needed** in JSX/HTML.

### Navigation (`<s-app-nav>`)
```tsx
// Replaces NavigationMenu React component from v3
// Active link is auto-matched by current URL
<s-app-nav>
  <s-link href="/">Home</s-link>
  <s-link href="/products">Products</s-link>
  <s-link href="/settings">Settings</s-link>
</s-app-nav>
```

### Save Bar (`<s-save-bar>`)
```tsx
// Declarative save bar
<s-save-bar id="my-save-bar">
  <button variant="primary" id="save-btn">Save</button>
  <button id="discard-btn">Discard</button>
</s-save-bar>

// Or: attach automatically to a form with data-save-bar attribute
<form data-save-bar onSubmit={handleSubmit}>
  {/* save bar appears automatically when form is dirty */}
</form>
```

### Modal (`<s-modal>` for inline, `<s-app-window>` for src-based)
```tsx
// Inline modal
<s-modal id="confirm-modal" heading="Confirm action" size="base">
  <s-text>Are you sure?</s-text>
  <s-button slot="primary-action" variant="primary" onclick="handleConfirm()">Confirm</s-button>
  <s-button slot="secondary-actions" onclick="handleCancel()">Cancel</s-button>
</s-modal>

// Open/close programmatically
document.getElementById('confirm-modal').show();
document.getElementById('confirm-modal').hide();
```

```tsx
// Src-based modal (separate route loaded in iframe)
<s-app-window id="my-modal" src="/modal-route" heading="My Modal" size="large">
  <s-button slot="primary-action" variant="primary">Save</s-button>
</s-app-window>
```

**Modal limitations:** Custom JS and template tags are not copied into the modal iframe. Use `postMessage` to communicate between main app and modal frames.

### Page with Title Bar actions
```tsx
<s-page heading="Products">
  <s-button slot="primary-action" variant="primary">Add product</s-button>
  <s-button slot="secondary-actions">Export</s-button>
  <s-link slot="breadcrumb-actions" href="/">Home</s-link>

  {/* page content */}
</s-page>
```

---

## Authentication & Fetch

App Bridge **automatically injects auth headers** into `fetch()` for your app's origin. No manual setup required for standard API calls.

```js
// This fetch is auto-authenticated:
const res = await fetch('/api/products');

// For other origins, add them to the allowlist:
// <meta name="shopify-app-origins" content="https://other-api.example.com" />
```

To disable auto-auth (manual auth apps):
```html
<meta name="shopify-disabled-features" content="fetch" />
```

---

## Common Patterns

### Authenticated backend call with manual token
```tsx
export function SyncButton() {
  const shopify = useAppBridge();

  async function sync() {
    const toastId = shopify.toast.show('Syncing...');
    try {
      const token = await shopify.idToken();
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Sync failed');
      shopify.toast.hide(toastId);
      shopify.toast.show('Sync complete!');
    } catch (e) {
      shopify.toast.hide(toastId);
      shopify.toast.show('Sync failed', { isError: true });
    }
  }

  return <button onClick={sync}>Sync Products</button>;
}
```

### Resource picker with selection
```tsx
export function ProductPickerButton() {
  const shopify = useAppBridge();

  async function openPicker() {
    const selected = await shopify.resourcePicker({ type: 'product', multiple: false });
    if (selected?.length) {
      const [product] = selected;
      shopify.toast.show(`Selected: ${product.title}`);
    }
  }

  return <s-button onClick={openPicker}>Pick Product</s-button>;
}
```

### Auto save bar on form
```tsx
export function SettingsForm() {
  const [name, setName] = useState('');

  return (
    <form data-save-bar method="post" action="/api/settings">
      <s-text-field
        label="App name"
        name="appName"
        value={name}
        onInput={(e) => setName(e.target.value)}
      />
      {/* Save bar appears automatically when field is dirty */}
    </form>
  );
}
```

---

## ⚠️ MANDATORY: Search Docs Before Writing Code

Never guess at App Bridge API signatures or web component props. Always search first:

```
mcp__shopify-dev-mcp__search_docs_chunks(
  prompt: "<API name or component>",
  conversationId: "<current conversation id>"
)
```

Examples:
- `"shopify.resourcePicker options filter"`
- `"s-app-nav web component props"`
- `"s-save-bar discard button"`
- `"shopify.toast.show options"`
- `"s-app-window src modal heading"`

---

## ⚠️ Import Rules

| What | Import from |
|---|---|
| `useAppBridge` hook | `@shopify/app-bridge-react` |
| TypeScript types | `@shopify/app-bridge-types` |
| Polaris component types | `@shopify/polaris-types` |
| Web components (`s-*`) | **No import** — globally registered |

**NEVER import from:** `@shopify/app-bridge` (v3 — deprecated), `@shopify/polaris`, `@shopify/polaris-react`, `@shopify/polaris-web-components`

---

## Key Reference URLs

- App Bridge APIs: https://shopify.dev/docs/api/app-bridge
- App Home overview: https://shopify.dev/docs/api/app-home
- App Bridge web components: https://shopify.dev/docs/api/app-home/app-bridge-web-components
- Toast API: https://shopify.dev/docs/api/app-home/apis/user-interface-and-interactions/toast-api
- useAppBridge hook: https://shopify.dev/docs/api/app-home/apis/react-hooks/useappbridge
- Migration guide: https://shopify.dev/docs/api/app-bridge/migration-guide
