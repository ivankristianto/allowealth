/**
 * Places `.popover-panel` popovers by their trigger, closes them on a choice and adds arrow keys.
 * Open, close, Escape and outside clicks come from the Popover API itself.
 */

export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';

interface Box {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const PANEL_SELECTOR = '.popover-panel';
const OPEN_PANEL_SELECTOR = `${PANEL_SELECTOR}:popover-open`;
const VIEWPORT_MARGIN = 8;
const SM_BREAKPOINT = '(min-width: 40rem)';
const MENU_ITEM_SELECTOR = '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])';
// Choosing one of these closes the panel; multi-select panels opt out with data-keep-open.
const CHOICE_SELECTOR = '[role="menuitem"], [role="option"], .menu button, .menu a';

/** `data-placement` sets the default; `data-placement-sm` overrides it from the sm breakpoint. */
export function resolvePlacement(
  dataset: { placement?: string; placementSm?: string },
  isSm: boolean
): Placement {
  if (isSm && dataset.placementSm) return dataset.placementSm as Placement;
  return (dataset.placement as Placement | undefined) ?? 'bottom-start';
}

/**
 * Fixed-position offsets for a panel whose margin box is `panel`, flipped to the other side
 * when it would leave the viewport and clamped inside it horizontally.
 */
export function computePosition(
  trigger: Box,
  panel: { width: number; height: number },
  viewport: { width: number; height: number },
  placement: Placement
): { top: number; left: number } {
  const [side, align] = placement.split('-') as ['top' | 'bottom', 'start' | 'end'];

  const below = trigger.bottom;
  const above = trigger.top - panel.height;
  const fitsBelow = below + panel.height <= viewport.height - VIEWPORT_MARGIN;
  const fitsAbove = above >= VIEWPORT_MARGIN;
  let top = side === 'bottom' ? below : above;
  if (side === 'bottom' && !fitsBelow && fitsAbove) top = above;
  if (side === 'top' && !fitsAbove && fitsBelow) top = below;

  const preferred = align === 'start' ? trigger.left : trigger.right - panel.width;
  const maxLeft = viewport.width - VIEWPORT_MARGIN - panel.width;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(preferred, maxLeft));

  return { top: Math.round(top), left: Math.round(left) };
}

/** Index ArrowDown/ArrowUp moves to, wrapping at both ends. `current` is -1 when no item has focus. */
export function nextMenuIndex(
  key: 'ArrowDown' | 'ArrowUp',
  current: number,
  count: number
): number {
  if (current === -1) return key === 'ArrowDown' ? 0 : count - 1;
  const step = key === 'ArrowDown' ? 1 : -1;
  return (current + step + count) % count;
}

function findTrigger(panel: HTMLElement): HTMLElement | null {
  const triggers = document.querySelectorAll<HTMLElement>(
    `[popovertarget="${CSS.escape(panel.id)}"]`
  );
  return Array.from(triggers).find((t) => t.getClientRects().length > 0) ?? triggers[0] ?? null;
}

function place(panel: HTMLElement): void {
  const trigger = findTrigger(panel);
  if (!trigger) return;

  const isSm = window.matchMedia(SM_BREAKPOINT).matches;
  // `data-sheet-sm` panels dock to the bottom edge below sm through their own classes.
  if (panel.hasAttribute('data-sheet-sm') && !isSm) {
    panel.style.top = '';
    panel.style.left = '';
    panel.style.transformOrigin = 'bottom';
    return;
  }

  // Margins (mt-2, mb-2) set the gap to the trigger, so position the margin box.
  const style = getComputedStyle(panel);
  const marginY = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
  const placement = resolvePlacement(panel.dataset, isSm);
  const { top, left } = computePosition(
    trigger.getBoundingClientRect(),
    { width: panel.offsetWidth, height: panel.offsetHeight + marginY },
    { width: document.documentElement.clientWidth, height: window.innerHeight },
    placement
  );
  panel.style.top = `${top}px`;
  panel.style.left = `${left}px`;
  panel.style.transformOrigin = placement.startsWith('top') ? 'bottom' : 'top';
}

function onBeforeToggle(event: Event): void {
  const panel = event.target;
  if (!(panel instanceof HTMLElement) || !panel.matches(PANEL_SELECTOR)) return;
  // The panel can't be measured until it is shown, so keep it invisible until toggle places it.
  if ((event as ToggleEvent).newState === 'open') panel.style.visibility = 'hidden';
}

function onToggle(event: Event): void {
  const panel = event.target;
  if (!(panel instanceof HTMLElement) || !panel.matches(PANEL_SELECTOR)) return;
  if ((event as ToggleEvent).newState !== 'open') return;
  place(panel);
  panel.style.visibility = '';
}

let framePending = false;
function schedulePlacement(): void {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(() => {
    framePending = false;
    document.querySelectorAll<HTMLElement>(OPEN_PANEL_SELECTOR).forEach(place);
  });
}

function onClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const choice = event.target.closest(CHOICE_SELECTOR);
  const panel = choice?.closest<HTMLElement>(OPEN_PANEL_SELECTOR);
  if (panel && !panel.hasAttribute('data-keep-open')) panel.hidePopover();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  if (!(event.target instanceof Element)) return;

  const trigger = event.target.closest<HTMLElement>('[popovertarget][aria-haspopup="menu"]');
  const panel =
    event.target.closest<HTMLElement>(OPEN_PANEL_SELECTOR) ??
    (trigger ? document.getElementById(trigger.getAttribute('popovertarget') ?? '') : null);
  if (!panel?.matches(':popover-open')) return;

  const items = Array.from(panel.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
  if (items.length === 0) return;

  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLElement);
  items[nextMenuIndex(event.key, current, items.length)]?.focus();
}

// Listeners sit on document and window, which outlive Astro's page swaps, so register once.
let initialized = false;

export function initPopovers(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener('beforetoggle', onBeforeToggle, true);
  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('scroll', schedulePlacement, { capture: true, passive: true });
  window.addEventListener('resize', schedulePlacement, { passive: true });
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown);
}
