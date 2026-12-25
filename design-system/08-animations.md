# Animations (Motion)

**Version:** 1.0.0 | **Library:** Motion (replaces framer-motion)

This document covers animation patterns using the **Motion** library for client-side animations in Astro applications.

## Installation

```bash
bun add motion
```

## Import Pattern

```astro
---
import { animate } from 'motion/mini';
---
```

Use design tokens for standard durations:

```typescript
import { animate } from 'motion/mini';
import { animationDuration } from '@/lib/tokens';

animate(element, { opacity: [0, 1] }, { duration: animationDuration.normal, ease: 'easeOut' });
```

## Standard Animation Durations

| Duration | Time  | Use Case                          |
| -------- | ----- | --------------------------------- |
| Fast     | 150ms | Micro-interactions (hover, focus) |
| Normal   | 300ms | Enter animations, transitions     |
| Slow     | 500ms | Page transitions, large elements  |

Prefer `animationDuration.fast | normal | slow` from `@/lib/tokens`.

## Standard Easings

| Easing    | Use Case                                |
| --------- | --------------------------------------- |
| easeOut   | Enter animations (elements appearing)   |
| easeIn    | Exit animations (elements disappearing) |
| easeInOut | State changes, transforms               |

## Enter/Exit Animations

### Toast and Modal

Toast uses CSS transform keyframes with Motion Mini. Its entry moves from `translateY(-10px) scale(.98)` to `none` in 180 ms. Dismissal lifts 6 px and fades in 140 ms. Both use the shared easing curve and respect reduced motion.

The centered modal uses its native dialog CSS transition. Leave focus and Escape handling to the browser.

### Fade Only

```typescript
// Simple fade in
animate(element, { opacity: [0, 1] }, { duration: 0.3 });

// Simple fade out
animate(element, { opacity: [1, 0] }, { duration: 0.2 });
```

## Common Patterns

### Stagger Children

```typescript
import { animate } from 'motion/mini';

// Animate list items one by one
const items = document.querySelectorAll('.list-item');

items.forEach((item, index) => {
  animate(
    item,
    { opacity: [0, 1], transform: ['translateY(10px)', 'none'] },
    { duration: 0.3, delay: index * 0.1, ease: 'easeOut' }
  );
});
```

### Scale In

```typescript
// Scale up from 95% to 100%
animate(element, { scale: [0.95, 1], opacity: [0, 1] }, { duration: 0.2, ease: 'easeOut' });
```

### Hover Interactions

```typescript
const button = document.querySelector('.interactive-button');

button.addEventListener('mouseenter', () => {
  animate(button, { scale: 1.05 }, { duration: 0.15, ease: 'easeOut' });
});

button.addEventListener('mouseleave', () => {
  animate(button, { scale: 1 }, { duration: 0.15, ease: 'easeOut' });
});
```

## Charts That Draw on View

Charts on Reports, Recurring Coverage, Schedule and Budget History draw once per page visit, when 60% of the chart (or of the screen, for a taller chart) is visible. A chart elsewhere stays still unless its page is added to this list. `src/lib/animations/draw-on-view.client.ts` owns the rule.

| Case                                                                                | Result                                         |
| ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| Arrival by a link inside the app                                                    | Each chart waits for the 60% rule              |
| Full page load                                                                      | HTML bars on screen are shown; canvases draw   |
| Filter, month, currency or theme change, partial update, reload of the same page    | A chart that has drawn is shown in final state |
| `prefers-reduced-motion: reduce`, printing, keyboard focus, no IntersectionObserver | Final state                                    |

Only bars, lines and donut segments move. Amounts, percentages, labels, axes and tables stay still.

**HTML bars:** put `data-draw` with a key unique to the page on the element that is watched, and `data-draw-fill` (`right`, `up` or `down`) on each bar. The bar slides into a parent that clips it, so its rounded end keeps its shape. Set `--draw-index` on the bars of one chart to stagger them. `ProgressBar` takes the key as `drawKey`. A renderer that replaces a region calls `watchBars(region)` in the same task.

```astro
<div class="h-2 overflow-hidden rounded-full" data-draw="savings">
  <div class="h-full rounded-full bg-accent" style="width: 60%" data-draw-fill="right"></div>
</div>
```

**Chart.js:** pass `plugins: [drawOnce('key')]` and `animation: chartAnimation()` from `@/lib/utils/chart-draw.client`. Bars grow from zero, lines run left to right and donuts sweep.

Timing comes from `--anim-duration-draw`, `--anim-easing-draw` and `--anim-stagger-draw` in `src/styles/tokens.css`; canvases use `animationDuration.slow`, the same 0.5s.

## Launch Logo Before App Lock

`src/styles/launch-logo.css` owns the logo that covers a page while App Lock is checked and the glide on the lock screen. Its size and place match the logo in `public/pwa/launch-*.png`: 20% of the short side of the screen, centred.

| Case                                                          | Result                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------ |
| `data-app-lock-pending`, `-masked` or `-shielded` on `<html>` | Page content is hidden and the logo is painted by `::before` |
| Browser tab, or the page load right after an unlock           | The logo fades in after 0.15s, so a quick check shows none   |
| Lock screen                                                   | The logo glides from that place to its own in 0.5s           |
| Reload to the lock screen does not happen within 2s           | A link to the lock screen appears under the logo             |
| `prefers-reduced-motion: reduce`                              | The lock screen shows its final state                        |

The logo is a CSS background, so screen readers do not announce it. Buttons on the lock screen work during the glide.

## CSS Transitions vs Motion

### Use CSS Transitions For:

- Simple hover/focus states
- Color/opacity changes
- Simple transforms (translate, scale)
- Performance-critical frequent animations
- **Theme transitions** (see below)

```css
.button {
  transition:
    background-color 0.15s ease-out,
    transform 0.15s ease-out;
}

.button:hover {
  background-color: var(--color-primary-hover);
  transform: scale(1.05);
}
```

### Theme Transitions

The `.theme-transition` utility class provides smooth color transitions when the user toggles between light and dark themes. This prevents jarring instant color changes on main content areas.

**When to use `.theme-transition`:**

- Main layout containers (sidebars, content areas)
- Cards and panels with solid backgrounds
- Components that change significantly between themes

**When NOT to use:**

- Components with their own animations (may conflict)
- Small interactive elements (buttons, inputs - they have their own hover transitions)
- Elements with complex background gradients

**Usage:**

```astro
<div class="card theme-transition"><!-- Card content --></div>
```

**CSS Definition (from globals.css):**

```css
@media (prefers-reduced-motion: no-preference) {
  .theme-transition {
    transition:
      background-color 0.3s ease,
      color 0.3s ease,
      border-color 0.3s ease;
  }
}
```

**Note:** The transition only applies when `prefers-reduced-motion: no-preference` to respect accessibility settings. The `html` and `body` elements already have theme transitions applied automatically.

### Use Motion For:

- Complex multi-property animations
- Enter/exit animations with cleanup
- Staggered sequences
- Animations requiring promises/callbacks
- Dynamic values (e.g., calculated positions)

```typescript
import { animate } from 'motion/mini';

animate(
  element,
  {
    opacity: [0, 1],
    transform: ['translateX(50px)', 'none'],
    scale: [0.9, 1],
  },
  { duration: 0.3 }
).then(() => {
  // Animation complete callback
  console.log('Animation finished');
});
```

## Performance Best Practices

### Animate Transform and Opacity Only

For smooth 60fps animations, prefer animating `transform` and `opacity` properties:

```typescript
// Good - GPU accelerated
animate(element, { opacity: [0, 1], transform: ['translateX(50px)', 'translateX(0)'] });

// Avoid - triggers layout
animate(element, { width: ['0px', '100px'] });
```

### Use will-change For Known Animations

```css
.animated-element {
  will-change: transform, opacity;
}
```

Remove `will-change` after animation completes to free up resources:

```typescript
element.style.willChange = 'transform, opacity';
animate(element, { opacity: [0, 1] }).then(() => {
  element.style.willChange = 'auto';
});
```

## Accessibility

### Respect Prefers-Reduced-Motion

```typescript
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!prefersReducedMotion) {
  animate(element, { opacity: [0, 1], transform: ['translateX(50px)', 'none'] }, { duration: 0.3 });
} else {
  // Skip animation or use instant state change
  element.style.opacity = '1';
}
```

## Library Migration Notes

### From Framer Motion to Motion

The project migrated from `framer-motion` to `motion` for better Astro compatibility:

**Framer Motion (old):**

```astro
<motion.div
  client:load
  initial={{ opacity: 0 }}
  animate={{ opacity: 1 }}
  transition={{ duration: 0.3 }}
/>
```

**Motion (current):**

```typescript
import { animate } from 'motion/mini';

animate(element, { opacity: [0, 1] }, { duration: 0.3 });
```

Key differences:

- Motion uses imperative `animate()` function instead of declarative components
- No need for `client:*` directives - works in any client-side script
- More flexible for dynamic DOM manipulation
- Smaller bundle size

## Further Reading

- [Motion Documentation](https://motion.dev/)
- [Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API)
- [Accessibility: Prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
