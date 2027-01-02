# Responsive Design

Mobile-first responsive patterns using **container queries** for component layouts and **viewport breakpoints** for page-level chrome.

## Container Queries (Preferred)

Components respond to their **container width**, not the viewport. This handles sidebar offsets, embedded contexts, and reusable layouts automatically.

### Breakpoints

```text
@xs: 320px   @sm: 384px   @md: 448px   @lg: 512px   @xl: 576px
@2xl: 672px  @3xl: 768px  @4xl: 896px  @5xl: 1024px @6xl: 1152px  @7xl: 1280px
```

### Viewport → Container Mapping

The sidebar is 256px wide (visible at `lg:` 1024px). Use this mapping when converting viewport breakpoints:

| Viewport       | Container        | Rationale                                |
| -------------- | ---------------- | ---------------------------------------- |
| `sm:` (640px)  | `@sm:` (384px)   | 640 - 256 = 384                          |
| `md:` (768px)  | `@2xl:` (672px)  | Closest breakpoint above 512 (768 - 256) |
| `lg:` (1024px) | `@3xl:` (768px)  | 1024 - 256 = 768                         |
| `xl:` (1280px) | `@5xl:` (1024px) | 1280 - 256 = 1024                        |

### Pattern

```html
<!-- 1. Add @container to parent wrapper (NO padding on this element) -->
<div class="@container">
  <!-- 2. Use @-prefixed breakpoints on children -->
  <div class="grid grid-cols-1 @3xl:grid-cols-2 gap-4 @sm:gap-6">
    <div>Card 1</div>
    <div>Card 2</div>
  </div>
</div>
```

### When to Use Container Queries

| Use container queries (`@`) | Use viewport breakpoints               |
| --------------------------- | -------------------------------------- |
| Component grids and layouts | Sidebar show/hide (`lg:drawer-open`)   |
| Card padding and spacing    | MainLayout chrome (`APP_GUTTER_CLASS`) |
| Show/hide within components | Navigation bar visibility              |
| Table ↔ card switching      | Top-level page structure               |
| Typography scaling in cards | —                                      |

### Rules

1. **`@container` must NOT have padding.** Container queries measure content-box width. Padding reduces the measured width, causing breakpoints to fire later than expected.

```html
<!-- ❌ Wrong: padding reduces measured width -->
<section class="@container p-6">...</section>

<!-- ✅ Correct: wrapper has no padding, section has padding -->
<div class="@container">
  <section class="p-6">...</section>
</div>
```

2. **Place `@container` on the outermost wrapper** of the component, not on inner elements.

3. **Use ResizeObserver instead of `matchMedia`** when JavaScript needs container-width awareness:

```typescript
// ❌ Viewport-based
const mql = window.matchMedia('(min-width: 1024px)');
mql.addEventListener('change', (e) => {
  /* ... */
});

// ✅ Container-based
const observer = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const isWide = entry.contentRect.width >= 1024;
    // ...
  }
});
observer.observe(containerElement);
```

### Migrated Components

These components use container queries (reference implementations):

- `BudgetCardGrid` / `BudgetCard` — POC, first migration
- `ReportChartsPartial` — 2-col chart grid
- `SummaryStrip` — page headline figures: one strip below md, StatCards from md in 1 to 4 columns by container width
- `TransactionSummaryCards` — summary region around `TransactionSummaryPartial` (a `SummaryStrip`) and its `SummaryStripSkeleton`
- `SpendingChart` — chart + legend layout
- `BudgetSummary` — `SummaryStrip`, then the status line and Budget Allocations, which a ResizeObserver opens from 1024px
- `BudgetHistoryTablePartial` — table ↔ card switching
- `dashboard.astro` — page-level grid
- `budget/history.astro` — page-level + table header

## Viewport Breakpoints

Still used for page-level chrome that does not depend on container width.

```typescript
sm: 640px   md: 768px   lg: 1024px   xl: 1280px   2xl: 1536px
```

## Mobile-First Approach

```html
<!-- ✅ Base → larger -->
<div class="text-sm @2xl:text-base @5xl:text-lg">
  <!-- ❌ Desktop-first -->
  <div class="text-lg @2xl:text-base @sm:text-sm"></div>
</div>
```

## Page Container Standard

MainLayout owns the page width. The header row and `<main>` share one gutter (`APP_GUTTER_CLASS`: 1rem, or the side safe area if that is wider, and 1.5rem from lg) and one container (`mx-auto w-full max-w-7xl`, 1280px) from `src/components/layouts/app-container.ts`, so the greeting, the header buttons and the cards share left and right edges at every width. Pages add no width cap or side padding of their own (`tests/architecture/app-container.test.ts`). A page that needs every column, such as `/schedule`, passes `fullWidth` to ProtectedLayout, which drops the cap for the header and the content together. Vertical padding stays `pt-4 pb-6 lg:pt-6`. The header is sticky and in flow, so nothing offsets content for it, and the scroll container pads its bottom by `--app-bottom-nav-h` (the docked tab bar below lg, `0px` from lg).

### Mobile Shell (below lg)

- **Header:** one 56px row: page title, currency switcher, and the page's `header-actions` slot (e.g. the `/transactions` overflow menu). Subtitles and the greeting show from lg only.
- **Way back:** [DESIGN.md](../DESIGN.md#way-back) says which pages pass `backLink={{ href, label }}` to their layout. The header shows an arrow and that name above the title at every width. Settings subpages have no subtitle.
- **Header slot:** below lg, MainLayout renders the `header` slot (period navigators, page actions) at the top of `<main>`, where it scrolls away. A page that places its own copy passes `headerSlotOnMobile={false}` to ProtectedLayout.
- **Tab bar:** docked to the bottom edge with five 48px slots: Home, Activity, add transaction, Accounts, More. More opens a `.modal.modal-sheet` dialog with every other page. The active or loading slot is one tinted shape around its icon and label. When large text leaves too little room, the slots wrap to a second row.
- **Header menu:** page actions that don't fit the phone layout (import, export, history) go in a `header-actions` overflow menu, as on `/transactions` and `/budget`.
- **Summaries:** every page's headline figures go through `SummaryStrip`. Below md they sit in one bordered strip (short amounts, exact value in `title` and for screen readers; four figures wrap to 2x2) instead of stacked metric cards; from md they are StatCards. `dense` keeps the `/transactions` strip to one 56px row.
- **Lists and tables:** below md a wide table becomes a card or summary list (accounts, the forecast ledger) rather than a horizontal scroller.
- **Row actions:** a tap on a transaction row opens its actions as a `.modal-sheet` dialog (`showModal()`), with focus returned to the row's trigger on close. From lg the Transactions page, an account's page and the Dashboard dock the same content in an `<aside>` beside the list instead (`TransactionRowPanel.astro`).
- **Bottom-anchored bars** (bulk actions) sit at `bottom-(--app-bottom-nav-h)` so the tab bar never covers them. `scroll-padding` on `<html>` keeps focused content clear of the header and the tab bar.

- **Safe areas:** pages render with `viewport-fit=cover`, so an element pinned to a screen edge must add the matching `--app-safe-top`, `--app-safe-right`, `--app-safe-bottom` or `--app-safe-left` (`globals.css`). `--app-header-top` and `--app-bottom-nav-h` already include them, and so do `.modal`, `.modal-sheet` and `Drawer`; content inside those adds none. A sheet with a sticky footer sets `pb-0` and pads the footer by `--app-safe-bottom` instead, as in `TransactionFiltersBar`.

**Do NOT add extra horizontal padding on mobile** - use only MainLayout's padding.

### Standard Pages (dashboard, transactions, budget)

```html
<div class="@container space-y-4 md:space-y-6">
  <!-- Page content with container query context -->
</div>
```

The layout already caps and pads the content, so the page wrapper sets only vertical rhythm and its container query context.

### Narrower Pages (forms, settings)

```html
<div class="space-y-6">
  <div class="max-w-2xl">
    <!-- Narrower content like forms -->
  </div>
</div>
```

Keep a narrow column left-aligned (no `mx-auto`) so its left edge stays on the header's edge. No extra padding.

## Common Patterns

### Grid Layout

```html
<!-- 1 col mobile, 2 at @3xl, 3 at @5xl -->
<div class="@container">
  <div class="grid grid-cols-1 @3xl:grid-cols-2 @5xl:grid-cols-3 gap-4 @2xl:gap-6"></div>
</div>
```

### Show/Hide

```html
<div class="hidden @3xl:block">Wide container only</div>
<div class="@3xl:hidden">Narrow container only</div>
```

### Tables

```html
<div class="@container">
  <!-- Desktop: table rows -->
  <div class="hidden @3xl:grid grid-cols-7">...</div>

  <!-- Mobile: card layout -->
  <div class="@3xl:hidden space-y-3">
    <div class="p-4">Card view...</div>
  </div>
</div>
```

### Typography

```html
<h1 class="text-2xl @3xl:text-3xl font-bold">Page Title</h1>
<p class="text-sm @2xl:text-base">Body text</p>
```

### Spacing

```html
<div class="p-4 @sm:p-6 @3xl:p-8">
  <div class="space-y-4 @2xl:space-y-6 @5xl:space-y-8"></div>
</div>
```

### Navigation

```html
<!-- Sidebar visibility still uses viewport breakpoints -->
<nav>
  <div class="hidden lg:flex gap-6">Desktop nav</div>
  <button class="lg:hidden">Menu</button>
</nav>
```

### Forms

```html
<!-- Full width mobile, half at @2xl -->
<div class="grid grid-cols-1 @2xl:grid-cols-2 gap-4">
  <input id="first-name" />
  <input id="last-name" />
</div>

<!-- Full width buttons mobile, auto at @sm -->
<button class="w-full @sm:w-auto">Submit</button>
```

## Touch Targets

Minimum **44x44px** on mobile.

```html
<button class="button min-h-[44px]">Tap me</button>
<button class="button-square w-11 h-11">X</button>
```

## Testing Checklist

- [ ] Test at 375px (mobile, no sidebar)
- [ ] Test at 1024px (sidebar visible, content ~720px — key breakpoint)
- [ ] Test at 1100px (sidebar + content ~800px)
- [ ] Test at 1440px (full desktop)
- [ ] Verify `@container` wrapper has no padding
- [ ] Touch targets ≥44px
- [ ] No horizontal overflow
- [ ] Text readable without zooming
