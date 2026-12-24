# Interactive Pages Architecture

This document describes the standard pattern for making pages interactive in this codebase. We use a **server-rendered HTML fragments** approach (similar to HTMX) instead of client-side DOM construction.

> **Important:** For client script initialization patterns (how to write `.client.ts` files that work with Astro ViewTransitions), see `.claude/rules/frontend/astro.md` → "Client Script Initialization". This architecture doc covers the server-to-client data flow; the rules file covers the client-side initialization patterns.

## Core Principle

> **Single Source of Truth**: All HTML rendering happens in Astro components. The client only injects pre-rendered HTML.

This eliminates duplication between server-side rendering (SSR) and client-side updates.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                           SERVER (Astro)                            │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────────────┐    ┌─────────────────┐    ┌────────────────┐  │
│  │ Page Component  │    │ Partial         │    │ API Endpoint   │  │
│  │ (SSR)           │    │ Components      │    │ (?_render=html)│  │
│  │                 │    │                 │    │                │  │
│  │ Uses partials   │───▶│ TransactionList │◀───│ Renders same   │  │
│  │ for initial     │    │ Partial.astro   │    │ partials for   │  │
│  │ render          │    │                 │    │ dynamic updates│  │
│  └─────────────────┘    └─────────────────┘    └────────────────┘  │
│                                                        │            │
└────────────────────────────────────────────────────────┼────────────┘
                                                         │
                                                         │ HTML fragments
                                                         ▼
┌─────────────────────────────────────────────────────────────────────┐
│                          CLIENT (JavaScript)                        │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────────────┐    ┌─────────────────┐    ┌────────────────┐  │
│  │ Island group    │    │ Region render   │    │ Page           │  │
│  │                 │    │                 │    │ Orchestrator   │  │
│  │ refresh()       │───▶│ swap contents   │◀───│                │  │
│  │ loading state   │    │ Animations      │    │ Event handlers │  │
│  │ latest wins     │    │ Accessibility   │    │ State mgmt     │  │
│  └─────────────────┘    └─────────────────┘    └────────────────┘  │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

## Implementation Guide

### 1. Create Partial Components

Partials are Astro components that render **only** the dynamic content without page wrappers.

```
src/components/partials/
├── TransactionListPartial.astro
├── TransactionSummaryPartial.astro
└── PaginationPartial.astro
```

**Example: `TransactionListPartial.astro`**

```astro
---
import TransactionCard from '../molecules/TransactionCard.astro';
import type { TransactionOutput } from '@/lib/types/transaction';

export interface Props {
  transactions: TransactionOutput[];
  showActions?: boolean;
}

const { transactions, showActions = true } = Astro.props;
---

{transactions.length > 0 ? (
  transactions.map((tx) => <TransactionCard transaction={tx} showActions={showActions} />)
) : (
  <div class="empty-state">No transactions found</div>
)}
```

### 2. Add HTML Rendering to API Endpoint

Use the `_render=html` query parameter convention to return HTML instead of JSON.

**API Response Utility: `src/lib/api/renderResponse.ts`**

```typescript
import { createRenderHelper } from '@/lib/api/renderResponse';

export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url);

  // Fetch data...
  const data = await fetchData();

  if (render.wantsHtml()) {
    // Use Astro Container API to render components
    const container = await AstroContainer.create();
    const html = await container.renderToString(MyPartial, {
      props: { data },
    });
    return render.html(html);
  }

  // Default: JSON response
  return render.json(data);
};
```

**Query Parameters:**

| Parameter   | Values                                 | Description                       |
| ----------- | -------------------------------------- | --------------------------------- |
| `_render`   | `html`, `json`                         | Response format (default: `json`) |
| `_partial`  | `list`, `summary`, `pagination`, `all` | Which partial(s) to render        |
| `_currency` | `IDR`, `USD`                           | Currency for formatting           |

### 3. Wrap each partial in an `IslandRegion`

The page paints each region with the same partial the API returns, so a reload cannot look different from a fresh load. `IslandRegion` renders a wrapper with `data-island-region={name}`; its optional `skeleton` slot renders a sibling with `data-island-skeleton={name}`, hidden until the region reloads.

```astro
<div class="@container relative">
  <IslandRegion
    name="summary"
    id="transaction-summary"
    class="inert:invisible"
    skeletonClass="absolute inset-0"
    overlay
  >
    <TransactionSummaryPartial {...props} />
    <Fragment slot="skeleton">...</Fragment>
  </IslandRegion>
</div>
```

`overlay` renders the skeleton after the region. Use it whenever an absolute skeleton covers the region: content that fades with a CSS transition keeps `visibility: visible` for the transition's duration, so a skeleton placed before it ends up underneath. The region's own classes decide how loading looks: `inert:invisible` with an absolute skeleton keeps the height (the summary), and `inert:opacity-50` dims the old content in place (the list). Without `overlay` the skeleton sits in the flow, so the group shows it only when the region has nothing to keep: no children, or the partial's empty state marked `data-island-empty`. It then hides the region and the skeleton takes its place. A reload with rows on screen shows no skeleton, so nothing below the region moves. A partial that is a single tag forwarding its props to a component the page already renders also counts as the same markup.

### 4. Create the page's island group

`createIslandGroup` in `src/lib/islands/island-group.client.ts` owns the fetch, the partial parser and the loading state. One group per page, one entry per region.

```typescript
const islands = createIslandGroup({
  endpoint: '/api/transactions',
  regions: {
    list: { render: renderTransactionListHtml }, // custom swap: animate rows, announce count
    summary: {},
    pagination: { busy: false }, // stays clickable while loading
  },
  currency: () => transactionsDataStore.get().currency,
});
```

`refresh(params, { regions, partial, endpoint })` then:

- sets `_render=html`, `_partial` (default `all`) and `currency` on the page's params, so no page can forget the currency filter
- marks each busy region `inert` and `aria-busy`, and shows its skeleton (an in-flow one only in place of an empty region), through attributes only
- aborts a request once every region it asked for has a newer request, and lets only the owner of a region render it or clear its loading state
- replaces each region's contents with its partial and leaves a region alone when the response has no partial for it
- treats every element with the region's name as one region: a layout that paints a slot twice (the report selector sits in the desktop header and again at the top of `main` below lg) gets both copies busied and rendered, and `render` runs once per copy
- resolves `{ status: 'rendered' }` or `{ status: 'superseded' }`, and throws only when it is still the latest request
- asks `endpoint` instead of the group's own route when one is passed. /budget/history paints one `table` region from `/api/budget/history` (monthly) or `/api/budget/category-trends` (trends), so a trends reload and a monthly one supersede each other like any two reloads

### 5. Wire up the page orchestrator

```typescript
async function fetchAndRender(): Promise<void> {
  const params = buildTransactionParams(filters);
  try {
    const result = await islands.refresh(params);
    if (result.status === 'superseded') return;
    syncPaginationState();
  } catch (error) {
    addToast(error.message, 'error');
  }
}

function cleanup(): void {
  islands.abort();
}
```

### Dependent requests

Some changes need one region before the rest. On the report pages a range change swaps the selector's period list, so `report-page.client.ts` refreshes `selector` with `partial: 'selector'` and then the content regions with `all`, both through the page's group. The selector region has `busy: false`, so its buttons stay usable. If the selector request is superseded, the newer change takes over; if it fails, the data still loads. A period change that lands before the selector arrives asks for the selector again, so the list never trails the range. Page-wide work that should run once (the period navigator and the selector's own script) runs after the refresh resolves `rendered`, not inside `render`.

## File Structure Convention

```
src/
├── components/
│   ├── atoms/IslandRegion.astro          # Region wrapper + skeleton slot
│   ├── partials/                          # Server-rendered fragments
│   │   ├── TransactionListPartial.astro
│   │   ├── TransactionSummaryPartial.astro
│   │   └── PaginationPartial.astro
│   └── organisms/
│       ├── TransactionsRenderer.client.ts # Row animations
│       └── TransactionsPage.client.ts     # Events, state, island group
├── lib/
│   ├── islands/
│   │   ├── partials.ts                    # Marker format: renderPartials, parsePartials
│   │   └── island-group.client.ts         # Fetch, loading state, latest-wins
│   └── api/renderResponse.ts              # _render param utility
└── pages/api/transactions/index.ts        # JSON or HTML partials
```

### Client Script Initialization

All `.client.ts` files MUST handle both initial page load AND Astro ViewTransitions navigation.

**See `.claude/rules/frontend/astro.md` → "Client Script Initialization" for the complete standard pattern, anti-patterns, and decision tree.**

## Partial Comment Markers

When returning multiple partials, the API route joins them with `renderPartials()` from `src/lib/islands/partials.ts`, and the island group splits them with `parsePartials()` from the same file:

```typescript
return render.html(renderPartials({ summary: summaryHtml, list: listHtml, pagination }));
```

```html
<!-- PARTIAL:summary -->
<div id="summary-cards-container">...</div>
<!-- PARTIAL:list -->
<article data-transaction-card>...</article>
```

`tests/architecture/island-groups.test.ts` fails when a client module outside `src/lib/islands/` parses markers or builds a `_render` URL, when server code writes a marker by hand, or when an API route in its `ISLAND_HOSTS` map renders a partial its page does not paint on first load. None of the checks has an allowlist.

## Single Fragments

A widget that swaps one element, rather than a group of page regions, fetches it with `fetchPartial()` from `src/lib/islands/fetch-partial.client.ts`. It adds `_render=html`, sends the CSRF header and throws a `PartialRequestError` carrying the server's message and status when the response is not ok. The caller keeps its own swap and failure handling:

```typescript
container.innerHTML = await fetchPartial(`/api/accounts/${accountId}/history`, {
  params: { limit: '10' },
});
```

The transaction and account history rows, the app password list and edit form, the session list, the category drill-down and the items of a long security activity line use it. The route returns plain HTML with no markers.

## Benefits

| Aspect          | Old Approach (DOM Construction) | New Approach (HTML Injection) |
| --------------- | ------------------------------- | ----------------------------- |
| **Duplication** | Component logic in 2 places     | Single source of truth        |
| **Maintenance** | Update server AND client        | Update once                   |
| **Bundle size** | Large (DOM construction code)   | Small (just injection)        |
| **Consistency** | Can drift between SSR/client    | Always consistent             |
| **Testing**     | Test both render paths          | Test one component            |

## Anti-Patterns to Avoid

### DON'T: Construct DOM manually on the client

```typescript
// ❌ BAD - Duplicates server component logic
function createTransactionRow(tx) {
  const article = document.createElement('article');
  article.className = 'group p-3 sm:p-4...';
  // 200+ lines of DOM construction...
}
```

### DO: Inject server-rendered HTML

```typescript
// ✅ GOOD - Single source of truth
function renderTransactionListHtml(html: string) {
  document.getElementById('list').innerHTML = html;
}
```

### DON'T: Duplicate formatting logic

```typescript
// ❌ BAD - Duplicates server-side formatting
function formatDate(date) { ... }
function formatCurrency(amount) { ... }
function getCategoryIcon(name) { ... }
```

### DO: Let the server handle formatting

```typescript
// ✅ GOOD - Server handles all formatting
// Just inject the pre-formatted HTML
container.innerHTML = serverRenderedHtml;
```

### DON'T: Toggle `hidden` on an element that has responsive display classes

```typescript
// ❌ BAD - the grid is `hidden md:grid`; removing `hidden` shows it on phones,
// and adding `hidden` loses to `md:grid` on desktop
document
  .querySelectorAll('[data-summary-container]')
  .forEach((el) => el.classList.remove('hidden'));
```

### DO: Wrap the partial in an `IslandRegion` and let the group toggle the region

The island group sets `inert`, `aria-busy` and the skeleton's `hidden` attribute on the wrappers. Attributes on the wrappers never fight the display utilities inside, and a render replaces everything in the region, so no old phone or desktop copy survives. ESLint (`no-restricted-syntax`) rejects `classList.add/remove/toggle('hidden')` in `*Renderer.client.ts` files and in `src/lib/islands/`.

Render the first paint through the same partial the API returns. Two copies of the markup drift.

## Migration Checklist

When moving a page onto an island group:

- [ ] Wrap each dynamic section's partial in an `IslandRegion` on the page
- [ ] Return the partials from the API route with `renderPartials()`
- [ ] Replace the page's fetch, parser and loading helpers with `createIslandGroup`
- [ ] Keep only custom render functions (animations, announcements) in the renderer
- [ ] Add the route and its page to `ISLAND_HOSTS` in `tests/architecture/island-groups.test.ts`
- [ ] Run the parity check (`bun run parity`) at 390px and 1440px

## Rollout

Pages moved one pull request at a time. Each removed its entries from the allowlists in `tests/architecture/island-groups.test.ts`; after PR 6 there are none.

| PR  | Scope                                                                                                                                                                                                                                                                                                                                         | Status            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1   | `src/lib/islands/`, `IslandRegion`, the guards, `bun run parity`; /transactions                                                                                                                                                                                                                                                               | #520              |
| 2   | /reports, /reports/expenses, /reports/income; multi-copy regions; the selector-then-data range change                                                                                                                                                                                                                                         | #521              |
| 3   | /budget and /budget/history, including the copy-budget button, `BudgetHistoryRenderer`'s `hidden` toggles and `api/budget/category-trends.ts`                                                                                                                                                                                                 | #522              |
| 4   | /recurring: four requests become one `_partial=all` response from `api/recurring/overview.ts`, with every control in the URL; parity cases for /recurring/forecast, which stays a GET form, and /forecast                                                                                                                                     | #524              |
| 5   | Every page summary on one `SummaryStrip` (phone strip below md, StatCards from md): transactions, the report pages, budget, recurring, the recurring forecast and accounts                                                                                                                                                                    | #525              |
| 6   | The six single-fragment fetchers call `fetchPartial()` (see Single Fragments); /accounts/categories and /forecast move onto island groups, so a saved assumption reloads the projection (#523); `api/recurring`, `/occurrences`, `/stats`, `/calendar` and the account-category writes stop answering `_render=html`; the allowlists are gone | #526              |
| 7   | /accounts: notice, strip, list, header menu and reconciliation reload from `GET /api/accounts?_render=html`; `loadAccountsView` feeds the page and the route, and a month change no longer reloads the page                                                                                                                                   | accounts redesign |
| 8   | /accounts: account dialogs, bulk add, the card Pay dialog and the drawer fire `accounts:changed` or `transactions-changed`, and the page reloads the same regions and refills an open account panel instead of reloading                                                                                                                      | #648              |
| 9   | /dashboard: summary, recent transactions, accounts and bills reload from `GET /api/dashboard?_render=html` after a transaction changes; `loadDashboardView` feeds the page and the route                                                                                                                                                      | dashboard card    |
| 10  | /recurring: Queue, Calendar and Templates are separate page loads joined by links with the Coverage page; `recurringViewParts` limits the first paint and each reload to the open view's regions                                                                                                                                              | navigation row    |

/reports/members stays a full soft navigation (`navigate()` with the new filters): it has no partial reloads, so nothing there can drift from a fresh load.

## Related Files

- `src/lib/islands/island-group.client.ts` - Island group
- `src/lib/islands/partials.ts` - Partial marker format
- `src/components/atoms/IslandRegion.astro` - Region wrapper
- `src/lib/api/renderResponse.ts` - Response format utility
- `src/pages/api/transactions/index.ts` - Reference API route
- `src/components/organisms/TransactionsPage.client.ts` - Reference orchestrator
- `src/components/organisms/report-page.client.ts` - Shared orchestrator for the three report pages, with a dependent selector request
- `e2e/tools/parity.spec.ts` - Reload parity check
