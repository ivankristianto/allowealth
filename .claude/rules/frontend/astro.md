---
paths:
  - 'src/components/**/*.astro'
  - 'src/pages/**/*.astro'
  - 'src/**/*.client.ts'
---

# Astro Patterns

## Interactive Pages Architecture

Server-rendered HTML fragments, not client-side DOM construction.

**Pattern**: Wrap each partial in an `IslandRegion` and reload the page's regions through one island group (`createIslandGroup` in `src/lib/islands/island-group.client.ts`). The group fetches `?_render=html`, parses the partials, owns the loading state and drops stale responses.

```typescript
// ✅ Correct: one island group per page
const islands = createIslandGroup({
  endpoint: '/api/transactions',
  regions: { list: { render: renderListHtml }, summary: {}, pagination: { busy: false } },
  currency: () => store.get().currency,
});
const result = await islands.refresh(params);

// ❌ Wrong: a page-local fetch, partial parser or loading toggle
const response = await fetch('/api/budgets?_render=html');
// ❌ Wrong: build HTML in JavaScript
const html = `<div class="card">${data.name}</div>`;
```

- ✅ **Paint the first load with the same partial the API returns** - `<IslandRegion name="summary"><TransactionSummaryPartial /></IslandRegion>`
- ✅ **Pass `overlay` when an absolute skeleton covers its region** - content that fades with a transition stays visible for its duration and paints over a skeleton placed before it
- ❌ **Toggle a `hidden` class in renderer or island code** - ESLint rejects it; the group sets `inert`, `aria-busy` and the skeleton's `hidden` attribute on the wrappers
- ❌ **Parse `<!-- PARTIAL: -->` markers or build `_render` URLs outside `src/lib/islands/`** - `tests/architecture/island-groups.test.ts` fails, with no allowlist
- ✅ **Fetch a single fragment with `fetchPartial()`** (`@/lib/islands/fetch-partial.client`) - for a widget that swaps one element; it throws `PartialRequestError` with the server's message

See `docs/architecture/002-interactive-pages.md` for full details.

## View Transition Compatibility

Astro view transitions swap the DOM but preserve module state. Init guards must be DOM-based, not module-based.

- ✅ **Use DOM-based init tracking (`element.dataset.initialized`)** - survives view transitions because new DOM elements don't carry the attribute
- ❌ **Use module-level `let initialized = false` flags** - module persists across soft navigations, flag stays `true`, new DOM elements never get listeners
- ✅ **Use `await import('astro:transitions/client')` dynamically** in `.client.ts` files that export pure functions for unit testing — `bun:test` can't resolve `astro:transitions/client`
- ❌ **Top-level `import { navigate } from 'astro:transitions/client'`** in testable `.client.ts` files — breaks unit tests outside Astro context
- ✅ **Make Back close an overlay with `claimOverlayEntry(close)`** (`@/lib/ui/overlay-history.client`) and call the returned release on every other close path; drawers and the row sheet use it
- ❌ **Push your own same-URL history entry or listen to `popstate` to close an overlay** — ClientRouter swaps the page on any popstate with state, and window listeners fire in the order they were added, so only a listener bound before the router (BaseLayout's head script) can hide the step
- ✅ **Consolidate dynamic imports before try/catch** — import `csrfFetch` and `addToast` once at the top of an async handler, not repeated in each branch

## Client Script Initialization (CRITICAL)

Scripts MUST work on initial load AND after ViewTransitions navigation. The golden rule: **Always listen to `astro:page-load`, never rely solely on `DOMContentLoaded`.**

Astro runs a bundled `<script>` **once per full page load**. Setup at module top level never sees DOM swapped in by a soft navigation.

### Required Pattern for All Client Scripts

```typescript
// ✅ CORRECT: onPageReady runs setup when the DOM is parsed and after every soft navigation
import { onPageReady } from '@/lib/page-lifecycle.client';

function initMyComponent(signal: AbortSignal) {
  const container = document.querySelector('[data-my-component]');
  if (!container) return; // Also runs on pages without the component; return quietly

  container.addEventListener('click', handleClick);
  // Listeners on document/window/transition:persist elements outlive the page: pass the signal
  document.addEventListener('keydown', handleKeydown, { signal });
}

onPageReady(initMyComponent);
```

`onPageReady` keys each run on the swapped `<body>`, so the initial `astro:page-load` (which fires only after `window.load`) does not run setup twice, and it aborts the previous run's signal.

- ✅ **Pass `onPageReady` a named module-level function when more than one page starts the same module** - each page script calls the init once, and `onPageReady` starts a function once; pass: after a soft navigation across those pages, one press runs its handler once. An inline arrow function is new on every call, so its setup runs once per page script that called it
- ✅ **Declare an explicit `method` on every `<form>`** — `method="post"` for JS-handled forms; enforced by `src/__tests__/architecture/form-submission-safety.test.ts`
- ❌ **Leave `method` off a JS-handled form** — if the submit handler isn't bound yet (soft navigation, script still loading), the native submission is a GET and ClientRouter navigates to `?email=…&password=…`
- ❌ **Bind submit handlers at module top level** — the form swapped in by a soft navigation never gets the listener

Equivalent manual pattern used by existing scripts:

```typescript
const CONTROLLER_KEY = '__myComponentController';

// Window interface augmentation for type safety
declare global {
  interface Window {
    [CONTROLLER_KEY]?: AbortController;
  }
}

function initMyComponent() {
  // Cleanup previous listeners - abort on init replaces need for astro:before-swap
  window[CONTROLLER_KEY]?.abort();

  const controller = new AbortController();
  window[CONTROLLER_KEY] = controller;
  const { signal } = controller;

  // Query DOM elements
  const container = document.querySelector('[data-my-component]');
  if (!container) return;

  // Attach listeners with signal for auto-cleanup
  container.addEventListener('click', handleClick, { signal });
}

// Initialize on initial page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMyComponent, { once: true });
} else {
  initMyComponent();
}

// CRITICAL: Re-initialize after ViewTransitions navigation
document.addEventListener('astro:page-load', initMyComponent);
```

### Anti-Patterns That Cause Regressions

```typescript
// ❌ WRONG: Only DOMContentLoaded - breaks on ViewTransitions
document.addEventListener('DOMContentLoaded', () => {
  // This never runs after client-side navigation
});

// ❌ WRONG: Module-level init flag - breaks after ViewTransitions
let initialized = false;
function init() {
  if (initialized) return; // Stays true after navigation, new DOM never gets listeners
  initialized = true;
}
document.addEventListener('astro:page-load', init);

// ❌ WRONG: Element data attributes with transition:persist
// When element has transition:persist, data-bound attribute survives navigation
// and prevents re-attaching listeners to the persisted element
toggle.dataset.bound = 'true'; // Persists with transition:persist!
if (toggle.dataset.bound === 'true') return; // Skips after navigation

// ❌ WRONG: No cleanup - event listeners accumulate
document.addEventListener('click', handler); // Never removed, fires multiple times
```

### Common Issues and Solutions

| Issue                              | Cause                                       | Solution                                                     |
| ---------------------------------- | ------------------------------------------- | ------------------------------------------------------------ |
| Tabs stop working after navigation | Only `DOMContentLoaded`                     | Add `astro:page-load` listener                               |
| Toggles unresponsive               | `data-*-bound` + `transition:persist`       | Use `AbortController` + window key instead of DOM attributes |
| Duplicate event handlers           | No cleanup mechanism                        | Abort previous controller on init, use `{ signal }` option   |
| Stale DOM references               | Closures capture elements that get replaced | Use event delegation or re-query DOM on each interaction     |

### Decision Tree: When to Use Each Pattern

```
Does your component need to handle dynamic elements?
├── YES (elements added/removed dynamically)
│   └── Use event delegation with AbortController signal
│
└── NO (static elements, just needs re-init on navigation)
    └── Use onPageReady (signal for document/window listeners)
```

### For Persisted Elements (`transition:persist`)

When an element has `transition:persist`, use **event delegation** or **re-query DOM on each interaction** to avoid stale references:

```typescript
// ✅ CORRECT: Event delegation for persisted elements
function initComponent(signal: AbortSignal) {
  document.addEventListener(
    'click',
    (e) => {
      // Re-query DOM fresh on each interaction
      const button = (e.target as HTMLElement).closest('[data-action]');
      if (!button) return;

      const drawer = document.getElementById('drawer');
      // drawer is queried fresh, never stale
    },
    { signal }
  );
}
```

### Complete Working Example

```typescript
// src/components/organisms/ExamplePage.client.ts
import { animate } from 'motion/mini';

const CONTROLLER_KEY = '__examplePageController';

// Window interface augmentation for type safety
declare global {
  interface Window {
    [CONTROLLER_KEY]?: AbortController;
  }
}

function initExamplePage() {
  // Cleanup previous - abort on init pattern
  window[CONTROLLER_KEY]?.abort();

  const controller = new AbortController();
  window[CONTROLLER_KEY] = controller;
  const { signal } = controller;

  // Query elements
  const page = document.querySelector('[data-example-page]');
  if (!page) return;

  const viewButtons = page.querySelectorAll('[data-view-option]');

  // Attach listeners with auto-cleanup
  viewButtons.forEach((btn) => {
    btn.addEventListener(
      'click',
      async () => {
        const view = btn.getAttribute('data-view-option');
        await switchView(view);
      },
      { signal }
    );
  });
}

// Run on initial load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initExamplePage, { once: true });
} else {
  initExamplePage();
}

// Re-run after ViewTransitions
document.addEventListener('astro:page-load', initExamplePage);
```

## Client Scripts

Use `.client.ts` files with `data-*` attributes to pass server values to client.

```astro
<!-- ✅ Correct: Use data attributes -->
<dialog data-modal data-backdrop-close={backdropClose ? 'true' : 'false'}>
  <script>
    import { animate } from 'motion/mini'; // Works!
    const modal = document.querySelector('dialog[data-modal]');
    const backdropClose = modal?.dataset.backdropClose === 'true';
  </script>
</dialog>

<!-- ❌ Wrong: define:vars breaks npm imports -->
<script define:vars={{ backdropClose }}>
  import { animate } from 'motion/mini'; // Error!
</script>
```

For SSR and prerendered pages, follow the [deployment CSP rules](../backend/deployment.md#content-security-policy).

**Rules:**

- ❌ **Never use inline `on*` handler attributes (`onclick`, `onchange`, `onsubmit`, ...) in Astro templates** - the production CSP allows scripts by nonce only, so browsers drop them; dev allows `'unsafe-inline'`, which hides the bug locally. Use `data-*` attributes (e.g. `data-open-modal="<id>"`) and attach handlers in `<script>` blocks. `src/__tests__/architecture/inline-event-handlers.test.ts` enforces this
- ❌ **Never mix `define:vars`, `is:inline`, or `type="module"` with npm imports**
- ✅ **Use `data-*` attributes** to pass server values to client scripts
- ✅ **Extract `data-action` from DOM, don't use `define:vars`**

## TypeScript in Components

```astro
<!-- ❌ Wrong: TypeScript in inline script tags -->
<script>
  const items: string[] = ['a', 'b']; // Error: TS not supported
</script>

<!-- ✅ Correct: Use separate .ts file -->
<script>
  import { processItems } from './component.client.ts';
  processItems();
</script>
```

**Rules:**

- ❌ **Use TypeScript types in client-side `<script>` tags** - Astro's inline scripts don't support TS annotations
- ✅ **Use TypeScript in separate `.ts` files** for client-side code
- ✅ **Define component props with interfaces**

## Slots

- ❌ **Call `Astro.slots.render()` only to test whether a slot has content** - it renders the slot's components, and their `<script>` tags, into a string you discard; Astro then counts those scripts as emitted, so the real render ships without them (period navigators stopped responding)
- ✅ **Forward a slot only when the page passed it** - `{Astro.slots.has('header') && <slot name="header" slot="header" />}`; an always-forwarded slot makes `has()` true downstream. An expression-forwarded slot still counts as present, so hide an empty wrapper with `empty:hidden`

## Component Props

```astro
---
export interface Props {
  title: string;
  variant?: 'primary' | 'secondary';
  className?: string;
}

const { title, variant = 'primary', className = '' } = Astro.props;
---

<div class={`component ${variant} ${className}`}>{title}</div>
```

## User Object

```typescript
// ✅ Correct: Access properties directly
const user = Astro.locals.user;
const name = user.name;
const email = user.email;

// ❌ Wrong: user.attributes doesn't exist
const name = user.attributes.name; // Error
```

**Rules:**

- ❌ **Access `user.attributes.property`** - User type has properties directly (`user.name`, `user.email`)

## Astro.locals Types

```typescript
// ✅ Correct: Centralize in src/env.d.ts
declare global {
  namespace App {
    interface Locals {
      user: User | null;
    }
  }
}

export {};
```

**Rules:**

- ❌ **Declare `Astro.locals` types in multiple files** - centralize in `src/env.d.ts` only
- ✅ **Use `declare global { namespace App { ... } }`** when `env.d.ts` has imports
- ✅ **Add `export {}` at the end** of module-scoped type files

## Toast Notifications

```astro
<script>
  import { addToast } from '@/lib/stores/toastStore';

  addToast('Budget saved!', 'success');
  addToast('Failed to save budget', 'error');
  addToast('Budget limit reached', 'warning');
</script>
```

**Rules:**

- ✅ **Use toast system (`addToast`)** for the outcome of an action
- ✅ **Answer every press of a submit or action button on the page itself** - pass: each press, including one that validation refuses, changes something visible: a field message, a loading button, a status text or a toast. Fail: a handler returns early, catches an error or leaves the refusal to the browser's validation bubble with nothing new on the page. For field messages, set `novalidate`, give each field a `FieldError`, and call `fieldRules(form, …).refuse()` from `@/lib/forms/field-rules.client` first in the submit handler; `tests/architecture/form-refusals.test.ts` checks the markup
- ❌ **Use `alert()`, `confirm()`** - use toast notifications or confirmation modals

## API Endpoint Naming

```bash
# ✅ Correct: No underscore prefix
src/pages/api/budgets.ts       → /api/budgets

# ❌ Wrong: Underscore prefix (Astro treats as private)
src/pages/api/_budgets.ts      → 404 (Astro ignores)
```

**Rules:**

- ❌ **Name Astro API endpoints with `_` prefix** - Astro treats `_`-prefixed files as private, silently 404s

## Vite SSR Runtime

Astro uses Vite for SSR. These patterns apply to any server-side code processed by Vite.

### Bun Runtime

```bash
# ✅ Correct: Force Bun runtime
"dev": "bun --bun astro dev"

# ❌ Wrong: Astro CLI has #!/usr/bin/env node shebang, runs under Node.js
"dev": "astro dev"
```

**Rules:**

- ✅ **Use `bun --bun` flag for dev/preview scripts** - Astro CLI shebang defaults to Node.js
- ❌ **Assume `bun run dev` runs Astro under Bun** - the shebang overrides, causing Node.js execution
- ✅ **Verify actual runtime with `ps aux`** before assuming Bun APIs are available

### Module Loading in Vite SSR

```typescript
// ✅ Correct: Use createRequire for runtime-only module loading
import { createRequire } from 'node:module';

function loadDriver() {
  const dynamicRequire = createRequire(import.meta.url);
  return dynamicRequire('bun:sqlite');
}

// ✅ Correct: Static import for externalized Node.js builtins
import fs from 'node:fs';

// ❌ Wrong: Bare require() — Vite transforms modules into ESM scope
const fs = require('node:fs'); // "require is not defined"
```

**Rules:**

- ❌ **Use bare `require()` in files processed by Vite SSR** - Vite transforms modules into ESM scope where `require` is not defined, even with `bun --bun`
- ✅ **Use `createRequire(import.meta.url)` for runtime-only module loading** - works in both Bun and Node.js ESM contexts
- ✅ **Use static `import` for externalized Node.js builtins** (`node:fs`, `node:path`) - safe since they're in `ssr.external`
- ❌ **Assume `createRequire` resolves `.ts` files in Vite SSR** - `createRequire` only resolves `.js`, `.json`, `.node`

## Common Patterns

### Modal

```astro
<dialog class="modal" data-modal data-backdrop-close>
  <div class="modal-body">
    <slot />
  </div>
</dialog>

<script>
  const modal = document.querySelector<HTMLDialogElement>('dialog[data-modal]');
  const openButton = document.querySelector('[data-open-modal]');

  // showModal() traps focus and closes on Escape; CSS in components.css animates it.
  openButton?.addEventListener('click', () => modal?.showModal());
</script>
```

### Form Submission with HTML Update

```astro
<form data-form>
  <input type="text" name="name" />
  <button type="submit">Save</button>
</form>

<script>
  const form = document.querySelector('form[data-form]');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const formData = new FormData(form);
    const response = await fetch('/api/save?_render=html', {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      const html = await response.text();
      document.querySelector('#results').innerHTML = html;
    }
  });
</script>
```

### Reading CSRF Token

```typescript
// ✅ Correct: Proper decoding loop
function getCsrfToken(): string | null {
  const cookies = document.cookie.split('; ');
  for (const cookie of cookies) {
    const [key, value] = cookie.split('=');
    if (key === 'csrf_token') {
      return decodeURIComponent(value);
    }
  }
  return null;
}

// ❌ Wrong: Breaks on base64
const token = document.cookie.split('csrf_token=')[1];
```

**Rules:**

- ✅ **Read CSRF token with proper decoding loop** - don't use `split('=')[1]` (breaks on base64)

## Client-Side Visibility & Data Attributes

- ✅ **Rely on Nano Stores `subscribe()` for initial visibility** - `subscribe()` fires immediately with current value, so SSR→client hydration handles visibility of elements like toggles and tab panels without SSR-side hacks
- ❌ **Wrap components in a div for SSR visibility when client toggles on the component's data attribute** - client code uses `querySelector('[data-year-toggle-group]')` to toggle `hidden` on the component's own root element; wrapping in an outer div means the client toggles the inner element while the outer div remains hidden
- ✅ **Make tab/toggle SSR state dynamic via `class:list`** - use `class:list={[condition && 'active-class']}` for SSR-correct initial tab states so `subscribe()` doesn't need to correct visual state

## UI Behavior Checklist

- ✅ **Think through mobile vs desktop UX separately** - mobile uses dropdowns, desktop uses inline icons
- ✅ **Add tooltips/labels to icon-only buttons proactively**
- ✅ **New client-side filters must compose with existing filters** - when adding a filter (e.g., overbudget toggle), ensure it composes with text search and applies to both card and table views; a card should only be visible when it passes ALL active filters
- ✅ **Keyboard event handlers must check activeElement** - when intercepting arrow keys or other navigation in modals/overlays, check if `document.activeElement` is input/textarea/select and skip to allow normal typing behavior
- ✅ **Scope DOM queries to the active view container** - when both card view and table view exist in DOM (one hidden), global `querySelectorAll` returns duplicates; scope queries to the visible view's container element
- ✅ **Update E2E tests when changing conditional rendering** - when changing from disabled-but-visible to conditionally-absent (`{condition && ...}` instead of disabled prop), E2E tests that assert `toBeVisible()` will fail; update to check visibility first and skip gracefully
