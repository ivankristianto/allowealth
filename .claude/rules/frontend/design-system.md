---
paths:
  - 'src/components/**/*.astro'
  - 'src/pages/**/*.astro'
  - 'src/styles/**/*.css'
---

# Design System

**Version:** 1.4.0 | **Framework:** Astro 7.x + Tailwind v4 (no component library)

## Visual Debugging with Chrome

Always verify component rendering in actual browser before declaring work complete.

**Pattern:**

1. Open page in Chrome at `http://<worktree>.expenses.local:4322`
2. Zoom in to inspect visual details (spacing, borders, alignment)
3. Check both desktop and mobile views (responsive testing)
4. Verify against reference implementations

**Rules:**

- ✅ **Visit page in Chrome to see actual rendered state** - HTML source doesn't reveal visual issues like awkward borders
- ✅ **Zoom in to inspect visual details** - `Cmd + Plus` to see spacing, borders, shadows
- ✅ **Test mobile view via DevTools device toggle** - mobile stacks differently than desktop
- ❌ **Trust template code review for visual correctness** - `border-t` in rounded card looks fine in code but wrong visually

## Core Rules

1. **Use design tokens** - Import from `@/lib/tokens` (never hardcode)
2. **Component classes first** - Use the owned classes in `src/styles/components.css`, then Tailwind utilities
3. **Accessibility required** - WCAG 2.1 AA (keyboard nav + ARIA + contrast)
4. **Mobile-first** - Base styles for mobile, enhance for desktop
5. **Semantic HTML** - Use `<button>`, `<nav>`, `<main>`, `<section>`
6. **Icons** - Use `@lucide/astro` for all icons
7. **Animations** - Use `motion/mini` for complex animations

## Import Tokens

```typescript
import { colors, fontSizes, spacing, tokenClasses } from '@/lib/tokens';
import { formatCurrency, formatPercentage } from '@/lib/formatting';
import { X, Plus, Pencil, Trash } from '@lucide/astro';
import { animate } from 'motion/mini';
```

## Colors

**Theme tokens** (from `src/styles/tokens.css`; `DESIGN.md` section 7 has every value and contrast ratio):

```typescript
'bg-surface'; // Page floor (white light / gray-900 dark)
'bg-surface-raised'; // Cards, hover fills (slate-50 / slate-800)
'bg-surface-strong'; // Pressed and selected fills (slate-200 / slate-700)
'border-edge'; // Default border (slate-200 / slate-700)
'border-edge-subtle'; // Dividers inside a card (slate-50 / slate-800)
'text-ink'; // Body text (slate-900 / slate-300); fade with /70, /60
'text-ink-muted'; // Secondary labels (slate-600 / slate-400)
'text-primary'; // Headings (slate-900 / slate-200)
'text-accent'; // Forest Signal (forest-700 / green-500)
'text-success'; // emerald-700 / emerald-400
'text-warning'; // amber-700 / amber-400
'text-danger'; // rose-600 / red-400
'text-info'; // sky-700 / sky-400
'text-on-accent'; // Text on an accent fill; every fill has an on-* pair
```

- ✅ **Pair a fill with its `on-*` text** (`bg-accent text-on-accent`, `bg-danger text-on-danger`)
- ✅ **Pick fills by elevation and lines by weight**: `surface` → `surface-raised` → `surface-strong`; `edge`, then `edge-subtle`. Fills are never `edge-*`, lines never `surface-*`
- ✅ **Use `divide-edge-subtle` or `border-edge-subtle` for dividers inside a card**
- ❌ **Use `divide-surface` for row separators** - it matches the background, so the divider disappears
- ❌ **Use the stored category colour as a class** - render it through `categoryColorClasses()` from `@/lib/category-colors`

**Color Tokens (JavaScript):**

```typescript
colors.primary; // #0f172a (slate-900 - headings, text)
colors.accent; // #15803d (forest-700 - CTAs, WCAG AA)
colors.success; // #047857 (emerald-700)
colors.warning; // #b45309 (amber-700)
colors.error; // #e11d48 (rose-600)
colors.info; // #0284c7 (sky-600)

colors.currency.idr; // #047857 (emerald-700)
colors.currency.usd; // #0284c7 (sky-600)

colors.status.ok; // #15803d (<80%)
colors.status.warning; // #b45309 (80-99%)
colors.status.danger; // #e11d48 (≥100%)
```

**Color Semantics:**

- Use `button-accent` for primary CTAs (forest green)
- Use `text-primary` for headings (slate)
- Use `focus:ring-accent` for focus states
- **Avoid Tailwind color names** (`text-slate-500`, `bg-gray-100`) - they don't change with themes

## Typography

```typescript
fontSizes.xs; // 0.8125rem (13px) - labels, minimum accessible size
fontSizes.sm; // 0.875rem (14px) - body (small)
fontSizes.base; // 0.9375rem (15px) - body (default)
fontSizes.md; // 1rem (16px) - emphasized
fontSizes.lg; // 1.0625rem (17px) - emphasized
fontSizes.xl; // 1.25rem (20px) - section headings
fontSizes['2xl']; // 1.5rem (24px) - page headings
```

## Spacing

```typescript
spacing.form; // 16px - form field gaps
spacing.card; // 24px - card padding
spacing.section; // 32px - section gaps
```

## Breakpoints

```typescript
sm: 640px   md: 768px   lg: 1024px   xl: 1280px   2xl: 1536px
```

## Button Rounding (HARD RULE)

**ALL buttons MUST have explicit rounding.** `.button` sets no radius of its own. Every button must include a `rounded-*` class.

| Context                      | Rounding                           |
| ---------------------------- | ---------------------------------- |
| Action bar / toolbar buttons | `rounded-lg sm:rounded-xl`         |
| Modal action buttons         | `rounded-2xl`                      |
| Form buttons                 | `rounded-lg`                       |
| Pagination buttons           | `rounded-2xl`                      |
| Ghost/square icon buttons    | `rounded-lg` (via `button-square`) |
| Dropdown item buttons        | set by `menu` and `menu-item`      |

- ✅ **Always add explicit `rounded-*` to every `button`** — `.button` has no default radius
- ✅ **Use responsive rounding** (`rounded-lg sm:rounded-xl`) for buttons that appear in toolbars
- ❌ **Use bare `button button-outline` or `button button-sm` without a `rounded-*` class** — produces inconsistent rounding

## ActionBar Button Classes

Use shared class presets from `@/lib/ui/action-button-classes` for ActionBar/toolbar buttons.

- ✅ Use `ghostBtn` for neutral secondary actions
- ✅ Use `accentGhostBtn` for primary toolbar actions
- ✅ Keep `min-h-11 min-w-11` (44x44px) for mobile touch target accessibility and consistent icon/button alignment
- ❌ Duplicate long button class strings inline across pages/components

## Component Classes

`src/styles/components.css` owns the primitives that call sites restyle with utilities. They sit in `@layer components`, so any utility on the same element wins. Only the variants the app uses exist; add a variant there before using it.

| Class                       | Variants                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `button`                    | `button-{primary,accent,success,warning,danger,ghost,outline}`, `button-{xs..xl}`, `button-{square,circle,wide,active,disabled}` |
| `card`                      | `card-section`, `card-heading`, `card-footer`                                                                                    |
| `badge`                     | `badge-{primary,accent,muted,info,success,warning,danger,ghost,outline}`, `badge-{xs,sm,lg}`                                     |
| `alert`                     | `alert-{info,success,warning,danger,subtle}`                                                                                     |
| `input` `select` `textarea` | `input-{sm,lg,invalid}`, `select-{sm,lg,invalid}`, `textarea-lg`                                                                 |
| `table`                     | `table-{striped,sm,md}`                                                                                                          |
| `link`                      | `link-{quiet,primary,accent,info}`                                                                                               |
| `menu`                      | `li.disabled`; `aria-current="true"` shows `menu-check`; `menu-item` outside lists, chosen by `data-selected` or `aria-pressed`  |
| `modal`                     | `modal-body`, `modal-footer`, `modal-blur`, `modal-sheet` (docked to the bottom edge, for phone menus and filters)               |
| `popover-panel`             | placement via `data-placement`                                                                                                   |

- ✅ **Button sizes work at breakpoints** (`button-sm md:button-md`): they are `@utility` rules that only set custom properties
- ❌ **Use a breakpoint prefix on any other component class** (`md:badge-lg`) - Tailwind v4 generates no variants for plain CSS classes; use utilities
- ❌ **Add a one-off look to `components.css`** - a class belongs there only when several call sites share it and restyle it

```html
<button class="button button-accent rounded-lg sm:rounded-xl">Primary CTA</button>
<button class="button button-ghost button-square rounded-lg" aria-label="Close">
  <X size="{24}" aria-hidden="true" />
</button>
<input class="input w-full" />
<div class="card bg-surface border border-edge">
  <div class="card-section">Content</div>
</div>
<div class="alert alert-warning">
  <TriangleAlert size="{20}" aria-hidden="true" />
  <span>Warning message</span>
</div>
```

Native controls and helpers:

- **Select**: `.select` keeps its end padding for the arrow and clips longer text there; set only the start padding (`pl-*`), since `px-*` and `pr-*` have no effect at the end
- **Checkbox / radio**: native input, `size-5 shrink-0 cursor-pointer accent-accent` (`size-6` for the default size)
- **Switch**: `switchSmClass` from `@/lib/ui/switch` on a checkbox with `role="switch"`
- **Spinner**: `spinnerClass(size)` from `@/lib/ui/spinner`; buttons use `setButtonLoading` from `@/lib/client-utils`
- **Divider**: `divider` from `@/lib/ui/divider`, plus `gap-4` when it has a label
- **Hint bubble**: `data-tip="…"` plus `data-tip-side="top|bottom|left|right"` on a wrapper; it shows on hover and on keyboard focus of a control inside. Touch users never see it, so use a popover for anything they must read

## Overlays

**Modal**: a native `<dialog class="modal">` opened with `showModal()`. The browser traps focus, closes it on Escape and paints `::backdrop`. Put content in `.modal-body`; add `data-backdrop-close` to close on a backdrop click (handled once in `@/lib/ui/dialog-backdrop-close.client`). Prefer `Modal.astro`.

```html
<dialog class="modal max-w-sm" data-backdrop-close>
  <div class="modal-body">
    <h3 class="text-lg font-bold">Sign out this device?</h3>
    <div class="modal-footer">
      <form method="dialog">
        <button class="button button-ghost button-sm rounded-xl">Cancel</button>
      </form>
    </div>
  </div>
</dialog>
```

**Dropdown / menu**: a button with `popovertarget` and a `popover` panel. The browser handles Escape, outside clicks and `aria-expanded`; `@/lib/ui/popover.client` places the panel next to its trigger, closes it when an item is chosen (unless the panel has `data-keep-open`) and moves focus with the arrow keys.

```html
<button type="button" popovertarget="row-123-menu" aria-haspopup="menu" aria-label="Actions">
  …
</button>
<ul
  id="row-123-menu"
  popover
  data-placement="bottom-end"
  role="menu"
  class="popover-panel menu w-44 rounded-xl border border-edge bg-surface p-2 shadow-lg"
>
  <li role="none"><button type="button" role="menuitem">Edit</button></li>
</ul>
```

**Bottom sheet (phones)**: a dialog that is a phone menu, filter panel or detail view adds `modal-sheet` to `modal` (a detail view centres itself from lg with `lg:m-auto`, as `CategoryDrillDownModal` does); it slides up from the bottom edge and keeps the same `showModal()`, Escape and `data-backdrop-close` behaviour. A phone row menu is a sheet, not a popover. The transaction row is one component at every width: a button (`data-row-open`) whose `data-row-sheet` JSON fills the row details. `TransactionRowDetails.astro` holds that content once and renders it in two hosts, filled by the same `fillRowSheet`. `ProtectedLayout` renders the modal `TransactionRowSheet` outside every list island: a bottom sheet on phones, a right-hand drawer with a dimmed backdrop from lg (the budget and report drill-downs). The Transactions page and an account's page also render `TransactionRowPanel`, an `<aside>` in a `data-row-panel-host` grid beside the list card; from lg a row in that host opens the aside instead, so the list narrows (20rem panel at lg, 26rem from xl) and stays scrollable. The Dashboard puts the same panel in its right column: Your Accounts and Upcoming Bills turn `invisible` in the same grid cell while it is open, so nothing changes size, and `liftIntoView` raises the panel over the summary when the space beside the list is too short for it. Focus moves into the aside, Escape, its close button or activating the shown row again returns focus to the row, Up and Down switch rows, opening and closing scroll the list so the row stays put, and after an island reload `syncRowPanel` refills it from the same transaction's new row or closes it. A transfer's details name From and To instead of Account and Category, and an exchange adds Sent, Received and Rate. The panel's code is `TransactionRowPanel.client`; the sheet's, and the `fillRowSheet` both share, is `TransactionRowSheet.client`. A row serializes its data once, in `data-row-sheet`: Edit, Duplicate and Delete read it through `rowDataForAction`, and their attributes and labels come from `rowActionAttributes`. Rows render with `aria-haspopup="dialog"`; `syncRowDisclosure` swaps it for `aria-controls` plus `aria-expanded` on rows beside the docked panel from lg, and back below lg (on load, soft navigation, breakpoint change, select mode and every reload); in select mode rows carry neither. `TransactionRowSheet.client` focuses the row before `showModal()` so focus returns to it. Items that hand off to another overlay carry `data-sheet-action`, which closes the modal sheet before the next one opens (the docked panel stays and refreshes); the edit history opens inside whichever host holds the button. From @lg a row shows Edit and Delete on hover (`data-row-actions`, the twin of swipe), and its category circle turns into the row checkbox on hover and in select mode. Both carry `tabindex="-1"`, so the keyboard gets one stop per row: Enter opens the row details, and in select mode the row button toggles its row (starting select mode closes the docked panel). From a 39rem list the row is one line: title, then fixed category, account, person and amount columns, wider from 52rem; below that the two-line row stays. There Edit and Delete float over the account and person columns, so amounts end at the day total's edge; select mode hides them. Each list sets `--amount-chars` to its longest amount, and the amount column and the overlay's offset both derive from it, so a long amount never slides under the buttons. Under a one-account filter (`filtersOneAccount`) the page and the API partial pass `showAccount={false}`, which leaves a 3rem spacer under the overlay so it stays off the category; a one-category list without day headers (the drill-down) passes `showCategory={false}`, which also drops the icon, and `showDate`. An account ledger passes `ledgerAccountId` (API `ledger_account_id`): every type, transfers into the account included, read from its side (a transfer in is `+` and green like income, out is `−` in ink, the category column names the other account), day totals are signed nets, and the account column and bulk selection are off. Edit, Duplicate and Delete (dialog and full swipe) live in `TransactionRowActions.client`, which any page with transaction rows starts with its own refresh hooks, plus `TransactionDeleteDialog` and, for the docked panel, a `data-row-panel-host` grid; the account page reloads itself after a change, and the Dashboard refreshes its island group. An account row opens its details the same way: `AccountRowDetails` in a docked `AccountRowPanel` (a `data-account-panel-host` grid from lg) or the `AccountRowSheet` below lg, filled from the row's `data-account-sheet` by `AccountRowPanel.client`. A Budget category row opens `BudgetCategoryPanel` in a `data-category-panel-host` grid from lg and `CategoryDrillDownModal` below; both hold `CategoryDetailsBody`, loaded by `createCategoryDetails`, and Reports opens the dialog at every width. The three panels share the `DockedPanel` aside; the transaction and category panels share their keyboard handling through `handleDockedPanelKey` (`TransactionRowPanel.client`, which every page already loads).

- ✅ **Render a sheet that list rows open once, outside the list island** - a reload of the island (filters, a delete committing) would remove a sheet that lives in a row while it is open
- ✅ **Dock row details as an `<aside>`, not a dialog** - `show()` is banned, and a non-modal panel keeps the list live; keep the ids unique with `idPrefix` and scope lookups to the host (`[data-row-details]`)
- ✅ **End a row that opens a docked panel with `OpenRowHint`, inside a `group/row` element** - pass: from lg the chevron shows in every row, turns accent on the row with `aria-expanded="true"`, and `openRowEndClass` on the row and its list header keeps amounts and totals on one right edge; below lg the row has no chevron
- ✅ **Bind row gestures with delegated document listeners** (`TransactionSwipe.client`), started from a script that is always on the page (`TransactionRowSheet.astro`) - rows from a partial update get no per-row binding, and a row component has no script of its own; ignore touches inside a `dialog` and those starting within 24px of the left edge (iOS back)
- ✅ **Decide a full-swipe delete on distance only** - a velocity rule turns a quick flick into a delete
- ❌ **Put a `modal-sheet` dialog inside a `space-y-*` parent** - the parent's margin overrides the sheet's `margin-top: auto` and the sheet opens at the top; wrap it with its sibling in one element
- ✅ **Give every popover a unique id** - rows rendered by `?_render=html` partials repeat; add an entity id and a random suffix
- ✅ **Keep `mt-2` / `mb-2` on the panel for the gap** - placement measures the margin box
- ❌ **Open a `<dialog>` with `show()` or the `open` attribute** - only `showModal()` makes it modal
- ❌ **Build focus traps or outside-click handlers by hand** - the platform does it

## Accessibility Requirements

**WCAG 2.1 AA mandatory:**

- **Semantic HTML**: Use `<button>`, `<nav>`, `<main>`, not `<div>`
- **Labels**: Every input needs `<label for="id">` or `aria-label`
- **Keyboard**: Tab to navigate, Enter/Space to activate, Esc to close
- **Focus**: Never remove outline without replacement
- **Contrast**: Text ≥4.5:1, UI ≥3:1
- **ARIA**: Use `aria-label`, `aria-describedby`, `role="alert"`
- **Touch**: Min 44x44px for mobile buttons
- **Disabled controls**: Use native `disabled` attribute, not just `aria-disabled`

## Common Patterns

### Icons with Labels

```astro
<!-- Button with icon -->
<button class="button button-accent">
  <Plus size={20} class="stroke-current" aria-hidden="true" />
  <span>Add Transaction</span>
</button>

<!-- Icon-only button -->
<button class="button button-ghost button-square" aria-label="Close">
  <X size={24} aria-hidden="true" />
</button>
```

### Animations

```astro
<script>
  import { animate } from 'motion/mini';

  const element = document.querySelector('.fade-in');
  animate(element, { opacity: [0, 1] }, { duration: 0.3, ease: 'easeOut' });
</script>
```

### Responsive Grid

```html
<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
  <!-- Mobile: 1 col, Tablet: 2 cols, Desktop: 3 cols -->
</div>
```

### Form Field

```astro
<FormField label="Name" htmlFor="name" required>
  <Input id="name" name="name" error={!!errors.name} errorMessage={errors.name} />
</FormField>
```

### Currency Display

```astro
<Currency amount={150000} currency="IDR" />
```

- ✅ **Format displayed money with `formatCurrency` or `formatExactCurrency` (`@/lib/formatting/currency`, or `currency-client` in client scripts), or a helper built on them** - they apply the workspace Hide decimals setting; a new formatter takes its fraction digits from `displayDecimals(currency)`
- ❌ **Display a money amount with `toLocaleString()`, or with more fraction digits than `displayDecimals(currency)`** - the amount ignores Hide decimals; exempt are amount inputs (`@/lib/formatting/amount-input`), exchange rates (`@/lib/finance/exchange`), and the scaled part of a figure of 1,000 or more (compact, thousands, K/M/B ticks)

### Loading State

```astro
---
import Skeleton from '@/components/atoms/Skeleton.astro';
import { spinnerClass } from '@/lib/ui/spinner';
---

<Skeleton variant="rectangular" width="33%" height="16px" />
<span role="status">
  <span class={`${spinnerClass('sm')} text-accent`} aria-hidden="true" />
  <span class="sr-only">Loading</span>
</span>
```

## Common Mistakes to Avoid

❌ Hardcoding values: `style="color: #10b981"`
✅ Use tokens: `class="text-success"`

❌ Non-semantic: `<div onclick="...">Submit</div>`
✅ Semantic: `<button type="submit">Submit</button>`

❌ Desktop-first: `@media (max-width: 768px)`
✅ Mobile-first: `class="text-sm md:text-base"`

❌ No labels: `<input placeholder="Name" />`
✅ With label: `<Label htmlFor="name">Name</Label><Input id="name" />`

❌ Color only: `<span class="text-red-500">Error</span>`
✅ Icon + text: `<TriangleAlert size={16} aria-hidden="true" /><span class="text-danger">Error</span>`

❌ Custom icons: `<svg>...</svg>` or emoji
✅ Lucide icons: `<Plus size={20} />`

❌ **Use `button button-ghost` inside colored alerts** (`alert-danger`, `alert-success`, `alert-info`) - ghost button has no visual boundary on colored backgrounds, failing WCAG SC 1.4.11 (Non-text Contrast ≥3:1 for interactive elements)
✅ **Use `underline font-bold` for secondary actions inside alerts** - underline is a universal interactive affordance that works on any alert color variant; keep underline on hover for discoverability

✅ **Use component classes directly**: `<button class="button button-accent">`

❌ **Hardcode sizes like `text-[10px]`** - breaks design system consistency
✅ **Use semantic classes**: `text-xs`, `text-sm`, `text-base`

❌ **Use `@xl:` container queries inside Card components** - Card.astro has no `@container`, queries resolve against page-level container. Use regular breakpoints (`xl:`) instead
❌ **Use `hoverable` on read-only Card components** - hover effect implies interactivity (clickable). Only use `hoverable` when the card triggers an action
❌ **Put title/description in ProtectedLayout header slot** - Header component renders title/subtitle from props. Slot is only for action buttons (refresh, export)
✅ **Add `data-testid` to major page sections and cards** - text-based locators break when heading text changes

❌ **Use responsive prefixes on custom CSS classes** (`md:rounded-card`, `lg:rounded-card-lg`) - Tailwind v4 only generates responsive variants for its own utilities, not custom classes defined in CSS
✅ **Use Tailwind utility equivalents**: `md:rounded-xl` (0.75rem = same as `--radius-card`), `rounded-card` is fine without responsive prefix

## Component Pattern

```astro
---
export interface Props {
  variant?: 'primary' | 'secondary';
  className?: string;
}

const { variant = 'primary', className = '' } = Astro.props;

const classes = ['base-classes', variant === 'primary' && 'primary-classes', className]
  .filter(Boolean)
  .join(' ');
---

<element class={classes}>
  <slot />
</element>
```

## Reference

For detailed patterns, see `design-system/` directory:

- `01-foundations.md` - Token details
- `02-components.md` - Component inventory
- `03-forms.md` - Form patterns
- `04-accessibility.md` - WCAG details
- `05-responsive.md` - Responsive patterns
- `06-data-visualization.md` - Charts, currency
- `07-patterns.md` - Page layouts
- `08-animations.md` - Animation patterns

## CSS Blur Performance (iOS Safari)

iOS Safari uses **software rendering** for large CSS blur radii instead of GPU acceleration. This causes severe slowdowns — first load 2-3s, reload 30s+ — on iPhone. Chrome, Firefox, and macOS Safari are unaffected.

**Root cause:** `blur()` and `backdrop-blur-*` on fixed-position or always-visible elements force the compositor to maintain GPU layers continuously. On reload, all resources arrive simultaneously, overwhelming iOS Safari's limited GPU memory.

### Allowed

- `backdrop-blur-md` on modal backdrops
- `backdrop-blur-sm` on drawer backdrops

### Disallowed

- `backdrop-blur-xl` or larger on fixed or always-visible elements
- Decorative `blur-*` blobs used as ambient glow
- Any permanent mobile compositor layer created by blur on a persistent surface

### Replacement Patterns

- Replace blur blobs with `radial-gradient` on a solid/transparent layer
- Replace `bg-surface/80 backdrop-blur-xl` with `bg-surface` on fixed headers and navbars
- Replace persistent blur backdrops outside the allowed transient overlays with solid backgrounds

### Verification

Run this repo-wide audit to inspect blur usage:

```bash
grep -r "backdrop-blur\|blur-" src/ --exclude-dir=node_modules
```

### Rules

- ✅ **Use `radial-gradient` instead of blur blobs** — `blur-[100px]` on a solid-color div = soft gradient; replace with `radial-gradient(ellipse ..., color-mix(in srgb, var(--color-accent) 10%, transparent) 0%, transparent 70%)` — zero GPU cost, same visual
- ✅ **Use solid backgrounds on fixed and sticky headers and navbars**: `bg-surface`, with no opacity step: page text shows through `bg-surface/95` while scrolling
- ✅ **`backdrop-blur-sm`/`backdrop-blur-md` on transient overlays is acceptable** — modal/drawer backdrops that are only shown momentarily are fine; the 8-12px radius doesn't trigger the iOS software fallback
- ❌ **`backdrop-blur-xl` or larger on `fixed` elements** — any element that is always visible (header, mobile nav, navbar) must not use backdrop-blur; this is the worst case: large radius + persistent layer + fixed position
- ❌ **`blur-[100px]` or larger on decorative blobs** — replace with `radial-gradient`; never use CSS `blur()` filter for ambient glow effects
- ❌ **`backdrop-blur-2xl` on mobile nav** — mobile nav is always visible on iPhone, making this a permanent GPU compositing layer on the device where iOS Safari performance matters most

### Severity Guide

| Usage                                   | Verdict    | Reason                                         |
| --------------------------------------- | ---------- | ---------------------------------------------- |
| `backdrop-blur-sm` on modal overlay     | ✅ OK      | Transient, small radius (8px)                  |
| `backdrop-blur-md` on drawer            | ✅ OK      | Transient, small radius (12px)                 |
| `backdrop-blur-xl` on fixed header      | ❌ Remove  | Always-on, large radius (24px)                 |
| `backdrop-blur-2xl` on fixed mobile nav | ❌ Remove  | Always-on, largest radius (40px), worst device |
| `blur-[120px]` on decorative div        | ❌ Replace | Use `radial-gradient` instead                  |
| `blur-3xl` on fixed background blob     | ❌ Remove  | Fixed position = permanent compositing layer   |

### Replacement Patterns

```html
<!-- BEFORE: blur blob (expensive) -->
<div class="absolute w-[70%] h-[70%] bg-accent/10 blur-[140px] rounded-full" />

<!-- AFTER: radial-gradient (free) -->
<div
  class="absolute inset-0 pointer-events-none"
  style="background: radial-gradient(ellipse 70% 70% at 20% 20%, color-mix(in srgb, var(--color-accent) 10%, transparent) 0%, transparent 70%);"
  aria-hidden="true"
/>
```

```html
<!-- BEFORE: backdrop-blur on fixed element -->
<header class="fixed ... bg-surface/80 backdrop-blur-xl">
  <!-- AFTER: solid background -->
  <header class="fixed ... bg-surface"></header>
</header>
```
