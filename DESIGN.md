---
name: Allowealth
description: Calm, trustworthy, precise financial tooling for a household. The Steady Ledger.
colors:
  surface: '#ffffff'
  surface-raised: '#f8fafc'
  surface-strong: '#e2e8f0'
  edge: '#e2e8f0'
  edge-subtle: '#f8fafc'
  ink: '#0f172a'
  ink-muted: '#475569'
  primary: '#0f172a'
  accent: '#15803d'
  accent-hover: '#166534'
  info: '#0284c7'
  success: '#047857'
  warning: '#b45309'
  danger: '#e11d48'
  on-color: '#ffffff'
  surface-dark: '#111827'
  surface-raised-dark: '#1e293b'
  surface-strong-dark: '#334155'
  ink-dark: '#cbd5e1'
  ink-muted-dark: '#94a3b8'
  primary-dark: '#e2e8f0'
  accent-dark: '#22c55e'
  accent-hover-dark: '#16a34a'
  on-accent-dark: '#052e16'
typography:
  display:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: '2.25rem'
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: '-0.025em'
  headline:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: '1.875rem'
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: '-0.025em'
  title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: '1.25rem'
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: 'normal'
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: '0.9375rem'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 'normal'
  label:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: '0.8125rem'
    fontWeight: 500
    lineHeight: 1
    letterSpacing: '0.025em'
  numeric:
    fontFamily: "'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, monospace"
    fontSize: '0.9375rem'
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 'normal'
rounded:
  field: '0'
  sm: '0.125rem'
  md: '0.375rem'
  lg: '0.5rem'
  card: '0.75rem'
  button: '1rem'
  full: '9999px'
spacing:
  form: '1rem'
  card: '1.75rem'
  section: '2rem'
components:
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.surface}'
    rounded: '{rounded.button}'
    padding: '0.625rem 1.25rem'
    height: '2.5rem'
    typography: '{typography.body}'
  button-primary-hover:
    backgroundColor: '{colors.accent-hover}'
    textColor: '{colors.surface}'
    rounded: '{rounded.button}'
  button-outline:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.accent}'
    rounded: '{rounded.button}'
    padding: '0.625rem 1.25rem'
    height: '2.5rem'
  button-ghost:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.button}'
  input-field:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.field}'
    padding: '0.5rem 0.75rem'
    height: '2.5rem'
    typography: '{typography.label}'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.card}'
    padding: '1.75rem'
  badge:
    backgroundColor: '{colors.surface-raised}'
    textColor: '{colors.ink}'
    rounded: '{rounded.full}'
    padding: '0.25rem 0.625rem'
    typography: '{typography.label}'
---

# Design System: Allowealth

## 1. Overview

**Creative North Star: "The Steady Ledger"**

Allowealth carries the quiet composure of a good accountant's hand. Money is stressful, so the interface never adds to the noise: figures are honest and exact, surfaces are calm, and nothing shouts. The green pen comes out only when it matters. Restraint is not the absence of design here, it is the design. The page recedes so the numbers can lead.

This is a **product** register and a **Restrained** color system: tinted slate neutrals carry the surface, and a single forest-green accent (Forest Signal) appears on roughly a tenth of any screen, reserved for the one action or status that deserves attention. Two themes are first-class and equally maintained: a bright light mode for daytime household glances and a comfortable, glare-free dark mode for late-night reviews. Components feel **refined and restrained**, furniture-grade craft, whisper-soft elevation, intentional edges. The system deliberately holds a small tension: fields are sharp-cornered (0 radius) for ledger-like precision, while buttons are softly rounded (16px) so the call to action feels approachable, not stern.

It explicitly rejects four things. It is not **gamified fintech** (no confetti, badges, streaks, dopamine nudges). It is not an **enterprise banking dashboard** (no heavy corporate chrome, no dense gray clutter). It is not a **generic SaaS template** (no cream-and-purple gradients, no hero-metric card rows, no identical icon grids). And it is not **crypto / neon dark** (no neon-on-black, no glowing gradients, no hype). This is serious, long-horizon, private money.

**Key Characteristics:**

- Restrained palette: tinted slate neutrals plus one forest-green signal.
- Forest Signal appears on ≤10% of any screen; its rarity is the point.
- Flat by default; depth comes from tonal layering, not heavy shadows.
- Sharp fields, soft buttons: a deliberate precision/approachability tension.
- Exact numbers in a tabular monospace; honesty over flattery.
- WCAG 2.1 AA in both themes; color is never the only signal.

## 2. Colors: The Steady Ledger Palette

A near-monochrome slate foundation, tinted cool, broken by a single deliberate forest green. Semantic colors are muted at the 600–700 level in light mode for AA contrast, then desaturated to the 400 level in dark mode to avoid glare.

Every colour is a token with a light and a dark value; the token table in section 7 lists them all. The names say what a colour is for, so a component never picks a hex or a Tailwind palette step.

### Primary

- **Forest Signal** (`accent`: `#15803d` light / `#22c55e` dark): The one accent. Primary CTAs, active navigation, focus rings, on-track status, positive confirmation. Hover deepens to `accent-hover` (`#166534` / `#16a34a`). It is rare on purpose: the more of it you see, the less it means.

### Neutral

- **Ink** (`ink`: `#0f172a` / `#cbd5e1`): Body text and icons. Fade it with an opacity step (`text-ink/70`) for secondary text.
- **Primary** (`primary`: `#0f172a` / `#e2e8f0`): Headings and the solid slate button. Same as ink in light mode, a step brighter in dark mode.
- **Ink Muted** (`ink-muted`: `#475569` / `#94a3b8`): Secondary text, labels, and the tooltip fill.
- **Surface** (`surface`: `#ffffff` / `#111827`): The body and sidebar floor.
- **Surface Raised** (`surface-raised`: `#f8fafc` / `#1e293b`): Cards, inputs on tinted rows and hover fills, one tonal step from the floor.
- **Surface Strong** (`surface-strong`: `#e2e8f0` / `#334155`): Pressed and selected fills, skeletons, two steps from the floor.
- **Edge** (`edge`: `#e2e8f0` / `#334155`) and **Edge Subtle** (`edge-subtle`: `#f8fafc` / `#1e293b`): Borders and dividers. Edge is the default; Edge Subtle is for rows inside a card.

### Tertiary (semantic status)

- **Success** (`success`: `#047857` / `#34d399`): Positive status, confirmations. Distinct from the accent so "this happened" reads apart from "do this".
- **Warning** (`warning`: `#b45309` / `#fbbf24`): Budget caution (80–99% spent).
- **Danger** (`danger`: `#e11d48` / `#f87171`): Over budget (≥100%), destructive actions, invalid fields.
- **Info** (`info`: `#0369a1` / `#38bdf8`): Neutral information, USD currency. Kept visually distinct from Forest Signal.
- **Category series** (`series-1` to `series-5`: blue, olive, slate, plum, teal): markers and faint row tints that tell groups of data apart on the schedule pages and the security activity chart, and the icon circles of account types on the Accounts list. They carry no status meaning and always come with a shape or a label. Section 7 lists the values.
- **Currency:** IDR renders in emerald (`#047857`), USD in sky (`#0369a1`), so currency is legible at a glance without reading the symbol.

### Named Rules

**The One Signal Rule.** Forest Signal covers ≤10% of any given screen. It marks the single most important action or the on-track state, nothing else. If two greens compete on one view, one of them is wrong.

**The Tinted Neutral Rule.** Never `#000` or pure `#fff` as a working text/border value. Neutrals are slate, tinted cool. Surfaces step tonally (surface → surface-raised → surface-strong), 6–10% luminance apart, so elevation reads without a shadow.

**The Honest Color Rule.** Status color always pairs with text or an icon. A red number is never the only signal that a budget is blown; color-blind and glancing users get the word too.

## 3. Typography

**Display / Body / Label Font:** Inter (with `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` fallback)
**Numeric Font:** SF Mono (with `Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, monospace` fallback)

**Character:** Inter is neutral, legible, and quietly modern; it gets out of the way. The monospace is reserved for figures so columns of money align to the digit and read as exact, the typographic signature of a ledger.

### Hierarchy

- **Display** (700, 2.25rem / 36px, line-height 1.25, tracking -0.025em): Rare, large moments only (auth screens, the occasional standout figure). Not for routine page chrome.
- **Headline** (700, 1.875rem / 30px, line-height 1.25): Major page identity where a page wants weight.
- **Title** (600, 1.25rem / 20px, line-height 1.375): Section and card headings. The workhorse heading inside the app.
- **Body** (400, 0.9375rem / 15px, line-height 1.5): Default reading text. Cap measured prose at 65–75ch. The base is intentionally restrained (15px) for dense financial views, never below 13px.
- **Label** (500, 0.8125rem / 13px, tracking 0.025em): Badges, metadata. A field label (`Label.astro`) is 14px, 600, `ink`, in sentence case. 13px is the accessible floor; nothing renders smaller.
- **Numeric** (500, SF Mono, tabular): Amounts, balances, totals. Aligns to the digit for scannable columns.

### Named Rules

**The Tabular Money Rule.** Currency and quantitative figures use the monospace stack so digits align in columns. Prose never uses it; mono is for numbers that must be compared, not for flavor. The dashboard's This Month card is the one exception: its amounts use Inter with tabular numerals.

**The 13px Floor Rule.** No text smaller than 13px (`text-xs`), ever. Hierarchy comes from weight (400 → 600 → 700) and scale, not from shrinking labels into illegibility.

## 4. Elevation

Flat by default. Depth is communicated first by tonal layering (the three-step surface ramp: surface → surface-raised → surface-strong), then by 1px borders, and only last by shadows. Light-mode shadows are whisper-soft, near-invisible ambient lift on cards (`0 1px 3px rgba(0,0,0,0.05)`), never the heavy drop shadows of a 2014 app. Dark mode leans almost entirely on the surface ramp and borders, since shadows barely read on near-black.

The single expressive exception is the **accent glow**: a soft, forest-tinted shadow (`0 10px 15px -3px rgb(21 128 61 / 0.25)`) reserved for primary CTAs. It is the one place the system permits a colored shadow, and it reinforces the One Signal Rule rather than competing with it.

### Shadow Vocabulary

- **Card** (`shadow-card`, `box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.05), 0 1px 2px 0 rgb(0 0 0 / 0.03)`): The resting state for cards. Barely there.
- **Ambient sm → lg** (`--shadow-sm` … `--shadow-lg`): Reserved for transient layers (dropdowns, popovers). Use the smallest that does the job.
- **Accent Glow** (`shadow-accent-glow`, `box-shadow: 0 10px 15px -3px rgb(21 128 61 / 0.25)`): Primary CTA only. The forest-tinted lift that says "this is the action".

### Named Rules

**The Flat-At-Rest Rule.** Surfaces are flat at rest and earn elevation through tone and border, not shadow. A shadow above `--shadow-sm` is a response to state (a floating menu, a CTA), never a default decoration. If it looks like a card is hovering for no reason, the shadow is wrong.

## 5. Components

Components are **refined and restrained**: precise edges, soft transitions (200ms, `cubic-bezier(0.4, 0, 0.2, 1)`), focus that is always visible.

### Buttons

- **Shape:** Softly rounded (`rounded-2xl`, 1rem / 16px) by default. Every button declares explicit rounding; `.button` has no radius of its own.
- **Primary (`button-accent`):** Forest Signal fill, `on-accent` text, `0.625rem 1.25rem` padding, `2.5rem` height, plus the accent glow shadow. This is the only button that glows.
- **Hover / Focus:** Background deepens (`#166534`); focus shows a 2px Forest Signal ring with 2px offset. `transition-all` 200ms.
- **Outline:** Transparent fill, Forest Signal text and 1px border, hover fills to `accent/10`. For secondary actions that still want the accent's authority.
- **Ghost:** Ink text with a 1px `edge` border, hover fills to `surface-raised`. For low-emphasis actions. Never a bare borderless ghost on a colored background (fails non-text contrast).

### Inputs / Fields

- **Style:** Sharp-cornered (`0` radius, the deliberate ledger edge), 1px `edge` border, `surface` fill, `2.5rem` height, 13px text.
- **Focus:** Border shifts to Forest Signal with a soft 2px ring at 25% opacity (`rgb(21 128 61 / 0.25)`). No glow, no jump.
- **Error / Disabled:** A field with `aria-invalid="true"` gets a 2px danger border and a message under it from `FieldError` (never color alone). Disabled uses native `disabled` plus reduced opacity.

### Cards / Containers

- **Corner Style:** Gently rounded (`rounded-card`, 0.75rem / 12px).
- **Background:** `surface`, separated from neighbours by a 1px `edge` border.
- **Border:** 1px `edge`. The border does the separating work; the shadow only whispers.
- **Shadow Strategy:** Resting `shadow-card` only (see Elevation). Hover lift is reserved for cards that are genuinely clickable.
- **Internal Padding:** `1.75rem` (28px). Never nest a card inside a card.

### Badges

- **Style:** `surface-raised` fill, `ink` text, fully rounded, `0.25rem 0.625rem` padding, weight 700, 13px.
- **State:** Semantic variants (success/warning/danger/info) follow the status palette and always include a word, not just a tint.

### Navigation (Sidebar + Mobile Bottom Nav)

- **Desktop sidebar:** 16rem wide, items at `0.625rem 1rem` padding, 22px icons. The **active item** is the one sanctioned use of a colored leading indicator: a 2px Forest Signal left border plus a faint left-to-right accent gradient wash. Hover fills to `surface-raised`.
- **Mobile bottom nav:** Docked, solid `surface` bar above the home indicator, with a round Forest Signal add button in the center. The **active item** is one rounded `accent/15` shape around icon and label: Forest Signal icon, semibold `ink` label.
- **States:** Default `ink-muted`, hover `surface-raised`, active Forest Signal text + indicator (sidebar) or tinted shape (bottom nav).

### Way Back

- **Detail pages:** a signed-in page outside `USER_MENU` and `ADMIN_MENU` (`src/components/layouts/nav-menu.ts`) passes `backLink` with its parent's address and title. It has no breadcrumb or second back link.
- **No arrow:** menu pages, the tab views of a menu page (Schedule, Recurring, Calculators), and steps without a parent (onboarding, app access).
- **Same view on return:** the address carries the parent's month and filters through `src/lib/navigation/way-back.ts`. After a month change on the page, the arrow opens the parent in that month.
- **Check:** `tests/architecture/way-back.test.ts` fails when a page outside the menu has no `backLink`, or a page in the second rule has one. `e2e/tests/way-back.spec.ts` covers the third.

## 6. Do's and Don'ts

### Do:

- **Do** keep Forest Signal to ≤10% of any screen: one primary action, on-track status, focus, active nav. Its rarity is its meaning (The One Signal Rule).
- **Do** render money and comparable figures in the SF Mono stack so digits align in columns, except on the This Month card (The Tabular Money Rule).
- **Do** build depth from the tonal surface ramp (`surface` `#ffffff`/`#111827` → `surface-raised` `#f8fafc`/`#1e293b` → `surface-strong` `#e2e8f0`/`#334155`) and 1px borders before reaching for a shadow.
- **Do** give buttons explicit `rounded-2xl` (16px) and keep fields sharp (0 radius). The tension is intentional.
- **Do** pair every status color with a word or icon; never signal "over budget" with red alone (The Honest Color Rule).
- **Do** maintain both themes as first-class; light uses 600–700 tokens for AA, dark desaturates to 400 to kill glare.
- **Do** keep text at 13px or larger and build hierarchy through weight and scale (The 13px Floor Rule).
- **Do** honor `prefers-reduced-motion`; motion is feedback, never required to understand state.

### Don't:

- **Don't** gamify. No confetti, badges-as-rewards, streaks, dopamine nudges, or mascots. Money is not a game.
- **Don't** build an enterprise banking dashboard: no dense gray corporate chrome, no clutter, no cold institutional density.
- **Don't** reach for generic SaaS clichés: no cream-and-purple gradients, no hero-metric card rows (big number + small label + gradient accent), no identical icon-heading-text card grids.
- **Don't** go crypto/neon: no neon-on-black, no glowing gradient surfaces, no hype. Forest stays muted; dark mode stays comfortable, never electric.
- **Don't** use a colored side-stripe border (`border-left`/`border-right` > 1px) on cards, list items, callouts, or alerts. The 2px Forest Signal indicator is permitted on the **active nav item only**, nowhere else.
- **Don't** use `background-clip: text` gradient text. Emphasis comes from weight and size, in a single solid color.
- **Don't** apply decorative glassmorphism or large `backdrop-blur` on fixed/always-visible surfaces (it tanks iOS Safari). Use solid fills (`bg-surface`) and `radial-gradient` instead of blur blobs.
- **Don't** let a second green compete with Forest Signal, nest cards, or drop a shadow heavier than `--shadow-sm` at rest.

## 7. Token Reference

Tokens are CSS custom properties registered in Tailwind's `@theme`, so each colour token also works as a utility on any colour prefix: `bg-surface`, `text-ink/70`, `border-edge`, `ring-accent`, `fill-danger`. The light values are the `@theme` defaults; `[data-theme='dark']` overrides them. The app defines them in `src/styles/tokens.css`. The marketing site (`apps/site`) uses the same names with its own copy in `apps/site/src/styles/globals.css`; the only value that differs is `danger` (`#be123c` on the site). The site has no accent glow.

### Colour

Contrast is WCAG 2.1 against the background named in the last column.

| Token                                           | Light     | Dark      | Use it for                                            | Contrast                                                        |
| ----------------------------------------------- | --------- | --------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| `surface`                                       | `#ffffff` | `#111827` | Page and sidebar floor, modals, popovers              |                                                                 |
| `surface-raised`                                | `#f8fafc` | `#1e293b` | Cards on a tinted area, hover fills, zebra rows       |                                                                 |
| `surface-strong`                                | `#e2e8f0` | `#334155` | Pressed or selected fills, skeletons, progress tracks |                                                                 |
| `edge`                                          | `#e2e8f0` | `#334155` | Default border and divider                            |                                                                 |
| `edge-subtle`                                   | `#f8fafc` | `#1e293b` | Dividers between rows inside a card                   |                                                                 |
| `ink`                                           | `#0f172a` | `#cbd5e1` | Body text and icons; fade with `/70` or `/60`         | 17.9 / 11.9 on `surface`                                        |
| `ink-muted`                                     | `#475569` | `#94a3b8` | Secondary labels; the tooltip fill                    | 7.6 / 6.9 on `surface`                                          |
| `on-ink-muted`                                  | `#ffffff` | `#111827` | Text on an `ink-muted` fill                           | 7.6 / 6.9                                                       |
| `primary`                                       | `#0f172a` | `#e2e8f0` | Headings, the solid slate button                      | 17.9 / 14.4 on `surface`                                        |
| `on-primary`                                    | `#ffffff` | `#111827` | Text on a `primary` fill                              | 17.9 / 14.4                                                     |
| `accent`                                        | `#15803d` | `#22c55e` | Forest Signal: primary CTA, active nav, focus ring    | 5.0 / 7.8 on `surface`                                          |
| `accent-hover`                                  | `#166534` | `#16a34a` | Hover fill of an accent control                       |                                                                 |
| `on-accent`                                     | `#ffffff` | `#052e16` | Text on an `accent` fill                              | 5.0 / 6.5 (dark: 5.4 hover, 5.7 pressed, 4.5 on `accent-hover`) |
| `success`                                       | `#047857` | `#34d399` | Done, on track, income                                | 5.5 / 9.2 on `surface`                                          |
| `warning`                                       | `#b45309` | `#fbbf24` | Budget at 80–99%, caution                             | 5.0 / 10.6 on `surface`                                         |
| `danger`                                        | `#e11d48` | `#f87171` | Over budget, destructive actions, invalid fields      | 4.7 / 6.4 on `surface`                                          |
| `info`                                          | `#0369a1` | `#38bdf8` | Neutral notices, USD amounts                          | 5.9 / 8.3 on `surface`                                          |
| `on-success` `on-warning` `on-danger` `on-info` | `#ffffff` | `#111827` | Text on the matching fill                             | same ratios as the row above                                    |

`accent-hover`, `danger-hover` and `danger-light` are the only hover and tint companions; other states mix the base colour (`hover:bg-accent/90`, `bg-danger/10`). The `status-ok`, `status-warning` and `status-danger` colours back the `.status-*` helpers.

### Category series

Five colours for telling groups of data apart at a glance, first used by the schedule pages. Each has a marker colour, a row tint and a stronger group-header tint. They are not status colours: none is the warning amber, the danger rose, the success emerald or Forest Signal.

| Token                     | Light     | Dark      | Use it for                                            | Contrast (light / dark)                                                            |
| ------------------------- | --------- | --------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `series-1` (blue)         | `#4081d2` | `#92c1fd` | Marker: Government bonds; installments; your changes  | 4.0 / 9.5 on `surface`, 3.6 / 7.7 on its row tint, 3.2 / 6.3 on its header tint    |
| `series-1-surface`        | `#ebf3ff` | `#1e2b3b` | Row tint of that category                             | `ink` 15.9 or better / 9.5 or better                                               |
| `series-1-surface-strong` | `#d7e8ff` | `#263951` | Group header tint                                     | `ink` 14.1 or better / 7.8 or better                                               |
| `series-2` (olive)        | `#81854b` | `#c5c184` | Marker: Corporate bonds; recurring bills; app changes | 3.9 / 9.6 on `surface`, 3.5 / 7.7 on its row tint, 3.1 / 6.3 on its header tint    |
| `series-2-surface`        | `#f3f4e5` | `#2b2c17` | Row tint of that category                             | `ink` 15.9 or better / 9.5 or better                                               |
| `series-2-surface-strong` | `#e7e9cc` | `#393a1a` | Group header tint                                     | `ink` 14.1 or better / 7.8 or better                                               |
| `series-3` (slate)        | `#515f6e` | `#d6e7f8` | Marker: Time deposits                                 | 6.5 / 14.1 on `surface`, 5.9 / 11.4 on its row tint, 5.3 / 9.4 on its header tint  |
| `series-3-surface`        | `#f0f3f5` | `#282a2d` | Row tint of that category                             | `ink` 15.9 or better / 9.5 or better                                               |
| `series-3-surface-strong` | `#e2e7eb` | `#34383d` | Group header tint                                     | `ink` 14.1 or better / 7.8 or better                                               |
| `series-4` (plum)         | `#3c012c` | `#af6d97` | Marker: Dividends                                     | 17.0 / 4.6 on `surface`, 15.2 / 3.8 on its row tint, 13.5 / 3.1 on its header tint |
| `series-4-surface`        | `#f9eff9` | `#322532` | Row tint of that category                             | `ink` 15.9 or better / 9.5 or better                                               |
| `series-4-surface-strong` | `#f2dff2` | `#433044` | Group header tint                                     | `ink` 14.1 or better / 7.8 or better                                               |
| `series-5` (teal)         | `#084741` | `#6db0a7` | Marker: Interest                                      | 10.6 / 7.1 on `surface`, 9.5 / 5.7 on its row tint, 8.6 / 4.6 on its header tint   |
| `series-5-surface`        | `#e6f7f4` | `#13302c` | Row tint of that category                             | `ink` 15.9 or better / 9.5 or better                                               |
| `series-5-surface-strong` | `#ccefe9` | `#12403b` | Group header tint                                     | `ink` 14.1 or better / 7.8 or better                                               |

Rules for the series:

- Always pair a series colour with a shape or a label. By simulation the five markers stay apart under normal, protan, deutan and tritan vision (smallest OKLab distance 0.110 in light, 0.088 in dark). The row tints share one lightness and one low chroma, so red-green colour blindness leaves them a single blue-to-yellow axis with room for about three steps: blue, grey and olive. Put those on categories that sit next to each other (0.020 or more between blue and olive in every vision). Slate, plum and teal tints fall close together there (0.001 to 0.010), so use them on rows that carry their own label.
- All five row tints keep the same strength: OKLCH lightness 0.96 and chroma 0.02 in light, 0.285 and 0.035 in dark; slate is the grey of the set. A new series changes hue only.
- Body text on a row tint is `ink` or `ink-muted` (6.8 / 5.5 or better). `warning` on a row tint is 4.48 to 4.54 in light mode, under the 4.5 that text needs, so use it there for icons only (3:1) and set the figure beside it in `ink`. Hover a tinted cell with a ring, not a fill, so its text keeps these ratios.
- A tint marks rows that belong to a category. Leave a cell on plain `surface` when it means "nothing here", for example a month a holding was not held.
- `src/lib/schedule/category-marks.ts` owns the mapping from category to series and shape.
- `src/lib/utils/account-row.ts` owns the mapping from account type to icon colour. An account circle is a 14% tint of its colour on `surface`, the transaction category formula, with the type's icon on it and the type label beside it. A series hue there says nothing about the same hue on the schedule pages.

Rules of thumb:

- Pair every `on-*` token with its fill. Never put `ink` on an `accent` fill or white text on a dark-mode fill.
- Pick a fill by elevation (`surface` → `surface-raised` → `surface-strong`) and a line by weight (`edge`, then `edge-subtle`). A border is never `surface-*`, a fill is never `edge-*`.
- Fade `ink` with `/70` or `/60` for secondary text (`/60` is 4.7 / 5.0 on `surface`). `/50` and fainter fall under AA (`/50` is 3.4 / 3.9), so keep them for icons, placeholders and disabled controls. In dark mode `/30` and `/40` are lifted to 50%, which is still not AA for text.
- An unselected option in a toggle or menu reads as `text-ink-muted`, never a faded `ink`: the tinted track behind it costs another step of contrast.
- Do not use Tailwind palette steps (`text-slate-500`, `bg-green-600`). They do not follow the theme.

### Type

Inter for text, the SF Mono stack for figures (section 3). The scale is Tailwind's with three overrides for the 13px floor: `text-xs` 13px, `text-base` 15px, `text-lg` 17px. Weights 400, 500, 600 and 700 only. `label-caps` is the uppercase, wide-tracked 13px label.

### Radius

Tailwind's scale, with `rounded-sm` at 2px. Field classes (`.input`, `.select`, `.textarea`) set no radius, so a bare field is square; most call sites add `rounded-lg` or larger. Buttons declare `rounded-lg` to `rounded-2xl` explicitly. Cards use `rounded-card` (12px) or `rounded-card-lg` (20px); at a breakpoint use the utility equivalent (`md:rounded-xl`).

From `rounded-lg` (8px) up, corners draw as a squircle where the browser supports `corner-shape` (the `--corner-shape` token). Other browsers keep a round corner at the same radius. Pills and circles (`rounded-full`, `.badge`) stay round. [design-system/01-foundations.md](design-system/01-foundations.md#border-radius) lists the radii.

### Spacing

Tailwind's 4px scale. Named presets: `spacing-form` 16px between fields, `spacing-card` 24px card padding, `spacing-section` 32px between sections.

### Shadow

| Token                | Value                                                          | Use                         |
| -------------------- | -------------------------------------------------------------- | --------------------------- |
| `shadow-card`        | `0 1px 3px 0 rgb(0 0 0 / 0.05), 0 1px 2px 0 rgb(0 0 0 / 0.03)` | Cards at rest               |
| `shadow-overlay`     | `0 20px 25px -5px rgb(0 0 0 / 0.1)`                            | Floating panels, hover lift |
| `shadow-accent-glow` | `0 10px 15px -3px rgb(21 128 61 / 0.25)`                       | The primary CTA only        |

Tailwind's `shadow-sm` to `shadow-2xl` remain for transient layers (dropdowns, popovers).

### Motion

Navigation uses `--duration-fast` (150ms), `--duration-normal` (300ms), `--ease-default` and `--ease-in-out`. Wide tables sit in `TableScrollHint`, whose edge cues follow the scroll position in CSS and whose chevrons use `--ease-in-out`. `table-header-pinned` on a table in that wrapper keeps its header under the app header while the page scrolls, in browsers with [single-axis scroll containers](https://developer.chrome.com/blog/single-axis-scroll-containers-ready-for-testing); calculators pin from lg only. Progress bars use `--anim-duration-slower` (1s) and `--anim-easing-default`. Charts on Reports, Recurring Coverage, Schedule and Budget History draw once when most of them is on screen, with `--anim-duration-draw` (0.5s), `--anim-easing-draw` and `--anim-stagger-draw` (10ms) ([design-system/08-animations.md](design-system/08-animations.md#charts-that-draw-on-view)). Components such as `.button` use 200ms. Honor `prefers-reduced-motion`.

### Component classes

`src/styles/components.css` holds the primitives; call sites restyle them with utilities.

| Class                       | Variants                                                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `button`                    | `button-primary`, `button-accent`, `button-success`, `button-warning`, `button-danger`, `button-ghost`, `button-outline`, `button-xs` to `button-xl`, `button-square`, `button-circle`, `button-wide`, `button-active`, `button-disabled` |
| `card`                      | `card-section` (padded body), `card-heading`, `card-footer`                                                                                                                                                                               |
| `badge`                     | `badge-primary`, `badge-accent`, `badge-muted`, `badge-info`, `badge-success`, `badge-warning`, `badge-danger`, `badge-ghost`, `badge-outline`, `badge-xs`, `badge-sm`, `badge-lg`                                                        |
| `alert`                     | `alert-info`, `alert-success`, `alert-warning`, `alert-danger`, `alert-subtle`                                                                                                                                                            |
| `input` `select` `textarea` | `input-sm`, `input-lg`, `input-invalid`, `select-sm`, `select-lg`, `select-invalid`, `textarea-lg`                                                                                                                                        |
| `table`                     | `table-striped`, `table-sm`, `table-md`                                                                                                                                                                                                   |
| `link`                      | `link-quiet` (underline on hover), `link-primary`, `link-accent`, `link-info`                                                                                                                                                             |
| `modal`                     | `modal-body`, `modal-footer`, `modal-blur`                                                                                                                                                                                                |
| `menu` `popover-panel`      | see `.claude/rules/frontend/design-system.md`                                                                                                                                                                                             |

## 8. Migrating From the DaisyUI Names

Allowealth started on DaisyUI and kept its token vocabulary after the package was removed. These are the replacements. `bun run aw design-tokens migrate` applies them to every folder the guard covers; pass globs to narrow it. It is idempotent, so it is safe to run again after a rebase. `bun run aw design-tokens migrate --check` lists what would change and exits 1, and `bun run aw design-tokens audit` also reports DaisyUI names the codemod cannot map (interpolated classes such as `` `btn-${variant}` ``, theme variables such as `--radius-selector`). `tests/architecture/design-token-names.test.ts` fails the build when one comes back.

### Colours

The prefix decides the `base-200` and `base-300` replacement: fill prefixes (`bg`, `from`, `via`, `to`, `fill`, `shadow`, `inset-shadow`, `ring-offset`, `accent`, `caret`) take the surface name, every other prefix takes the edge name.

| Old                 | New (fill prefix) | New (line or text prefix) |
| ------------------- | ----------------- | ------------------------- |
| `base-100`          | `surface`         | `surface`                 |
| `base-200`          | `surface-raised`  | `edge-subtle`             |
| `base-300`          | `surface-strong`  | `edge`                    |
| `base-content`      | `ink`             | `ink`                     |
| `neutral`           | `ink-muted`       | `ink-muted`               |
| `neutral-content`   | `on-ink-muted`    | `on-ink-muted`            |
| `primary-content`   | `on-primary`      | `on-primary`              |
| `secondary`         | `primary`         | `primary`                 |
| `secondary-content` | `on-primary`      | `on-primary`              |
| `accent-content`    | `on-accent`       | `on-accent`               |
| `info-content`      | `on-info`         | `on-info`                 |
| `success-content`   | `on-success`      | `on-success`              |
| `warning-content`   | `on-warning`      | `on-warning`              |
| `error`             | `danger`          | `danger`                  |
| `error-content`     | `on-danger`       | `on-danger`               |

Opacity modifiers and variants carry over unchanged: `hover:bg-base-200/50` becomes `hover:bg-surface-raised/50`.

### Custom properties

| Old                                                                                                            | New                                                |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `--color-base-100`                                                                                             | `--color-surface`                                  |
| `--color-base-200`                                                                                             | `--color-surface-raised`                           |
| `--color-base-300`                                                                                             | `--color-edge`                                     |
| `--color-base-content`                                                                                         | `--color-ink`                                      |
| `--color-neutral`, `--color-neutral-content`                                                                   | `--color-ink-muted`, `--color-on-ink-muted`        |
| `--color-secondary`, `--color-secondary-content`                                                               | `--color-primary`, `--color-on-primary`            |
| `--color-{primary,accent,info,success,warning}-content`                                                        | `--color-on-{primary,accent,info,success,warning}` |
| `--color-error`, `--color-error-content`                                                                       | `--color-danger`, `--color-on-danger`              |
| `--color-error-hover`, `--color-error-light`                                                                   | `--color-danger-hover`, `--color-danger-light`     |
| `--shadow-premium`, `--card-shadow`                                                                            | `--shadow-card`                                    |
| `--shadow-premium-lg`                                                                                          | `--shadow-overlay`                                 |
| `--btn-*`                                                                                                      | `--button-*`                                       |
| `--radius-selector`, `--radius-field`, `--radius-box`, `--size-selector`, `--size-field`, `--depth`, `--noise` | removed                                            |

### Classes

| Old                                                    | New                                            |
| ------------------------------------------------------ | ---------------------------------------------- |
| `btn`, `btn-*`                                         | `button`, `button-*`                           |
| `btn-secondary`, `btn-error`                           | `button-primary`, `button-danger`              |
| `badge-secondary`, `badge-neutral`, `badge-error`      | `badge-primary`, `badge-muted`, `badge-danger` |
| `alert-error`, `alert-soft`                            | `alert-danger`, `alert-subtle`                 |
| `input-error`, `select-error`                          | `input-invalid`, `select-invalid`              |
| `card-body`, `card-title`, `card-actions`              | `card-section`, `card-heading`, `card-footer`  |
| `modal-box`, `modal-action`                            | `modal-body`, `modal-footer`                   |
| `link-hover`                                           | `link-quiet`                                   |
| `table-zebra`                                          | `table-striped`                                |
| `shadow-premium`, `shadow-premium-lg`, `label-premium` | `shadow-card`, `shadow-overlay`, `label-caps`  |

`card`, `badge`, `alert`, `input`, `select`, `textarea`, `table`, `link`, `menu` and `modal` keep their names.

### Stored category colours

Category colours were saved to the database, and accepted by the API, as the DaisyUI class names of the day. Those values stay as they are: they are data keys now, not classes. `src/lib/category-colors.ts` owns the list (`CATEGORY_COLORS`) and turns a stored key into classes with `categoryColorClasses()` and into a colour variable with `categoryColorVar()`. Never put a stored colour straight into `class` or `var(--color-...)`. The codemod and the guard skip that module, the schema and the seed data.

| Stored key     | Label        | Renders as                       |
| -------------- | ------------ | -------------------------------- |
| `bg-primary`   | Slate Dark   | `bg-primary text-on-primary`     |
| `bg-secondary` | Slate        | `bg-primary text-on-primary`     |
| `bg-accent`    | Forest Green | `bg-accent text-on-accent`       |
| `bg-neutral`   | Gray         | `bg-ink-muted text-on-ink-muted` |
| `bg-success`   | Emerald      | `bg-success text-on-success`     |
| `bg-warning`   | Amber        | `bg-warning text-on-warning`     |
| `bg-error`     | Rose         | `bg-danger text-on-danger`       |
| `bg-info`      | Sky Blue     | `bg-info text-on-info`           |

Create and update accept only these eight keys (`CATEGORY_COLOR_KEYS`). A row saved before that check may hold another value; it stays in the database and renders as the default, `bg-neutral`. The one non-key value the mapping takes is `bg-surface-strong`, the placeholder for a transaction without a category.

### Values that changed

The rename keeps every value but two, both contrast fixes:

- Dark-mode `on-accent` is `#052e16`. The marketing site already used it; in the app it replaces white (including text hardcoded `text-white` on accent fills), which measured 2.3:1 on `#22c55e`. Measured in Chrome, the new pair is 6.5:1 at rest, 5.4:1 on the hover fill, 5.7:1 pressed and 4.5:1 on `accent-hover`.
- Light-mode `info` is sky-700 `#0369a1` instead of sky-600 `#0284c7`: 5.9:1 on white instead of 4.1:1, as text and under white `on-info` text.
