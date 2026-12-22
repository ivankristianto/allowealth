import { animate } from 'motion/mini';
import { dragAxis } from '@/lib/gestures/drag-axis';
import { SwipeGesture } from '@/lib/gestures/swipe';
import { afterOverlayHistory, claimOverlayEntry } from '@/lib/ui/overlay-history.client';

export const MONTH_SHEET_ID = 'schedule-month-sheet';
export const MONTH_SWIPE_PX = 56;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function slides(sheet: HTMLElement): HTMLElement[] {
  return Array.from(sheet.querySelectorAll<HTMLElement>('[data-month-slide]'));
}

export function shownMonth(sheet: HTMLElement): number {
  return slides(sheet).findIndex((slide) => !slide.hidden);
}

function markRibbon(index: number | null): void {
  document.querySelectorAll<HTMLElement>('[data-ribbon-index]').forEach((bar) => {
    bar.toggleAttribute('data-sheet-month', Number(bar.dataset.ribbonIndex) === index);
  });
}

export function showMonth(sheet: HTMLElement, index: number, from: -1 | 0 | 1 = 0): void {
  const all = slides(sheet);
  const target = all[index];
  if (!target) return;
  all.forEach((slide) => {
    slide.hidden = slide !== target;
    slide.style.transform = '';
  });
  const title = sheet.querySelector<HTMLElement>('[data-month-sheet-title]');
  if (title) title.textContent = target.dataset.monthLabel ?? '';
  for (const button of sheet.querySelectorAll<HTMLButtonElement>('[data-month-sheet-step]')) {
    const step = Number(button.dataset.monthSheetStep);
    const neighbour = all[index + step];
    button.disabled = !neighbour;
    button.setAttribute(
      'aria-label',
      neighbour
        ? `Show ${neighbour.dataset.monthLabel}`
        : step < 0
          ? 'No earlier month'
          : 'No later month'
    );
  }
  const focused = document.activeElement;
  if (focused instanceof HTMLButtonElement && focused.disabled) {
    sheet.querySelector<HTMLButtonElement>('[data-month-sheet-step]:not(:disabled)')?.focus();
  }
  sheet.querySelector<HTMLElement>('[data-month-sheet-track]')?.scrollTo({ top: 0 });
  sheet.querySelectorAll<HTMLElement>('[data-month-sheet-jump]').forEach((bar) => {
    bar.toggleAttribute('data-current', Number(bar.dataset.monthSheetJump) === index);
  });
  markRibbon(index);
  if (from !== 0 && !reducedMotion()) {
    animate(
      target,
      { transform: [`translateX(${from * 2}rem)`, 'none'], opacity: [0, 1] },
      { duration: 0.2, ease: 'easeOut' }
    );
  }
}

export function stepMonth(sheet: HTMLElement, step: -1 | 1): void {
  const index = shownMonth(sheet) + step;
  if (index < 0 || index >= slides(sheet).length) return;
  showMonth(sheet, index, step);
}

export function openMonthSheet(sheet: HTMLDialogElement, bar: HTMLElement): void {
  const index = Number(bar.dataset.ribbonIndex);
  if (sheet.open) return showMonth(sheet, index);
  showMonth(sheet, index);
  const release = claimOverlayEntry(() => sheet.close());
  sheet.onclose = () => {
    release();
    markRibbon(null);
  };
  sheet.style.removeProperty('transform');
  bar.focus({ preventScroll: true });
  sheet.showModal();
}

function bindMonthSwipe(sheet: HTMLDialogElement, signal: AbortSignal): void {
  let start: { x: number; y: number } | null = null;
  let axis: 'x' | 'y' | null = null;
  let dx = 0;
  const current = () => slides(sheet)[shownMonth(sheet)];
  sheet.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      start = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      axis = null;
      dx = 0;
    },
    { passive: true, signal }
  );
  sheet.addEventListener(
    'touchmove',
    (event) => {
      const touch = event.touches[0];
      if (!start || !touch) return;
      dx = touch.clientX - start.x;
      axis ??= dragAxis(dx, touch.clientY - start.y);
      const slide = current();
      if (axis === 'x' && slide && !reducedMotion()) slide.style.transform = `translateX(${dx}px)`;
    },
    { passive: true, signal }
  );
  const finish = () => {
    if (axis === 'x' && Math.abs(dx) >= MONTH_SWIPE_PX) {
      const before = shownMonth(sheet);
      stepMonth(sheet, dx < 0 ? 1 : -1);
      if (shownMonth(sheet) === before) current()?.style.removeProperty('transform');
    } else {
      current()?.style.removeProperty('transform');
    }
    start = null;
    axis = null;
  };
  sheet.addEventListener('touchend', finish, { passive: true, signal });
  sheet.addEventListener('touchcancel', finish, { passive: true, signal });
}

async function viewMonth(sheet: HTMLDialogElement, link: HTMLAnchorElement): Promise<void> {
  const closed = new Promise((resolve) => sheet.addEventListener('close', resolve, { once: true }));
  sheet.close();
  await closed;
  await afterOverlayHistory();
  const { navigate } = await import('astro:transitions/client');
  await navigate(link.href);
}

export function initMonthSheet(signal: AbortSignal): void {
  const sheet = document.getElementById(MONTH_SHEET_ID);
  if (!(sheet instanceof HTMLDialogElement)) return;

  document.addEventListener(
    'click',
    (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as Element;
      const bar = target.closest<HTMLElement>('[data-ribbon-index]');
      if (bar) {
        event.preventDefault();
        return openMonthSheet(sheet, bar);
      }
      const step = target.closest<HTMLElement>('[data-month-sheet-step]');
      if (step && sheet.contains(step)) {
        return stepMonth(sheet, Number(step.dataset.monthSheetStep) < 0 ? -1 : 1);
      }
      const jump = target.closest<HTMLElement>('[data-month-sheet-jump]');
      if (jump && sheet.contains(jump)) {
        const index = Number(jump.dataset.monthSheetJump);
        return showMonth(sheet, index, Math.sign(index - shownMonth(sheet)) as -1 | 0 | 1);
      }
      const view = target.closest<HTMLAnchorElement>('[data-month-sheet-view]');
      if (view && sheet.contains(view)) {
        event.preventDefault();
        void viewMonth(sheet, view);
      }
    },
    { signal, capture: true }
  );
  sheet.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if ((event.target as Element).closest('input, textarea, select')) return;
      event.preventDefault();
      stepMonth(sheet, event.key === 'ArrowLeft' ? -1 : 1);
    },
    { signal }
  );
  bindMonthSwipe(sheet, signal);

  const handle = sheet.querySelector<HTMLElement>('[data-month-sheet-handle]');
  if (handle) {
    const close = new SwipeGesture({
      direction: 'down',
      element: handle,
      target: sheet,
      onThreshold: () => sheet.close(),
    });
    signal.addEventListener('abort', () => close.destroy(), { once: true });
  }
}
