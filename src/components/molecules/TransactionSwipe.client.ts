/**
 * Swipe and long press on phone transaction rows. One set of delegated document listeners
 * serves every row, including rows a list reload swaps in.
 */

import { dragAxis } from '@/lib/gestures/drag-axis';
import { onPageReady } from '@/lib/page-lifecycle.client';

export const SWIPE_OPEN_PX = 144;
/** Touches that start this close to the left edge belong to the iOS back gesture. */
export const SWIPE_EDGE_PX = 24;
const OPEN_MIN_PX = 56;
const FULL_SWIPE_RATIO = 0.55;
const LONG_PRESS_MS = 500;
const CLICK_SUPPRESS_MS = 400;

export const SWIPE_DELETE_EVENT = 'transaction-swipe-delete';
export const LONG_PRESS_EVENT = 'transaction-row-long-press';

/** How a drag past the slop reads: a horizontal row swipe, or anything else (page scroll). */
export function classifyMove(dx: number, dy: number, isOpen: boolean): 'swipe' | 'other' | null {
  const axis = dragAxis(dx, dy);
  if (!axis) return null;
  // A closed row only swipes left; an open one can be dragged back right.
  return axis === 'x' && (dx < 0 || isOpen) ? 'swipe' : 'other';
}

/** Distance alone decides a full-swipe delete, so a quick flick only opens the actions. */
export function releaseOutcome(
  offset: number,
  rowWidth: number,
  allowFullSwipe = true
): 'delete' | 'open' | 'close' {
  if (allowFullSwipe && -offset > rowWidth * FULL_SWIPE_RATIO) return 'delete';
  if (-offset > OPEN_MIN_PX) return 'open';
  return 'close';
}

/** How far a row opens: `data-swipe-width` for rows with more than two actions. */
export function swipeOpenWidth(row: HTMLElement): number {
  return Number(row.dataset.swipeWidth) || SWIPE_OPEN_PX;
}

/** Rows marked `data-swipe-no-full` (accounts) only open; a long drag never deletes them. */
function allowsFullSwipe(row: HTMLElement): boolean {
  return !('swipeNoFull' in row.dataset);
}

interface Gesture {
  row: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  base: number;
  offset: number;
  mode: 'pending' | 'swipe' | 'other';
  longPress: ReturnType<typeof setTimeout> | null;
}

let openRow: HTMLElement | null = null;
let gesture: Gesture | null = null;
let suppressClickUntil = 0;
let lastPointerType = '';
// The pointer whose long press fired; the click its lift makes must not untick the row.
let longPressPointerId: number | null = null;

function parts(row: HTMLElement) {
  return {
    content: row.querySelector<HTMLElement>(':scope > [data-swipe-content]'),
    actions: row.querySelector<HTMLElement>(':scope > [data-swipe-actions]'),
  };
}

function setOffset(row: HTMLElement, offset: number, dragging: boolean): void {
  const { content, actions } = parts(row);
  if (content) {
    content.style.transition = dragging ? 'none' : '';
    content.style.transform = offset === 0 ? '' : `translateX(${offset}px)`;
  }
  if (actions) {
    actions.style.transition = dragging ? 'none' : '';
    actions.style.width = `${Math.max(0, -offset)}px`;
  }
}

/** Slides a row back shut, e.g. when Undo brings a fully swiped row back. */
export function closeSwipeRow(row: HTMLElement): void {
  setOffset(row, 0, false);
  delete row.dataset.armed;
  delete row.dataset.open;
  if (openRow === row) openRow = null;
}

function open(row: HTMLElement): void {
  if (openRow && openRow !== row) closeSwipeRow(openRow);
  setOffset(row, -swipeOpenWidth(row), false);
  delete row.dataset.armed;
  row.dataset.open = '';
  openRow = row;
}

function suppressNextClick(): void {
  suppressClickUntil = Date.now() + CLICK_SUPPRESS_MS;
}

function endGesture(): Gesture | null {
  const ended = gesture;
  if (ended?.longPress) clearTimeout(ended.longPress);
  gesture = null;
  return ended;
}

function onPointerDown(event: PointerEvent): void {
  lastPointerType = event.pointerType;
  // A new touch starts a new tap; only the click from the gesture that ended stays eaten.
  suppressClickUntil = 0;
  longPressPointerId = null;
  if (event.pointerType === 'mouse' || !event.isPrimary) return;
  const target = event.target instanceof Element ? event.target : null;
  // Undo is on a timer, so a tap on it must not be spent shutting an open row.
  if (!target || target.closest('dialog, [data-toast-action]')) return;

  const row = target.closest<HTMLElement>('[data-swipe-row]');
  if (openRow && !openRow.isConnected) openRow = null;
  if (openRow && openRow !== row) {
    // The first touch outside an open row only shuts it.
    closeSwipeRow(openRow);
    suppressNextClick();
    return;
  }
  if (!row || target.closest('[data-swipe-actions]')) return;
  if (row.closest('[data-select-mode="true"]')) return;
  if (event.clientX < SWIPE_EDGE_PX) return;

  const isOpen = row === openRow;
  const current: Gesture = {
    row,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    base: isOpen ? -swipeOpenWidth(row) : 0,
    offset: isOpen ? -swipeOpenWidth(row) : 0,
    mode: 'pending',
    longPress: null,
  };
  const checkbox = row
    .closest('[data-transaction-card]')
    ?.querySelector<HTMLInputElement>('input[data-bulk-select]');
  if (checkbox && !isOpen) {
    current.longPress = setTimeout(() => {
      if (gesture !== current || current.mode !== 'pending' || !row.isConnected) return;
      endGesture();
      try {
        navigator.vibrate?.(10);
      } catch {
        // Some browsers throw without a user gesture; the vibration is only a cue.
      }
      document.dispatchEvent(new CustomEvent(LONG_PRESS_EVENT, { detail: { checkbox } }));
      // The click comes when the finger lifts, however long the hold; onPointerUp eats it
      longPressPointerId = current.pointerId;
    }, LONG_PRESS_MS);
  }
  gesture = current;
}

function onPointerMove(event: PointerEvent): void {
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  if (!gesture.row.isConnected) {
    endGesture();
    return;
  }
  const dx = event.clientX - gesture.startX;
  const dy = event.clientY - gesture.startY;

  if (gesture.mode === 'pending') {
    const kind = classifyMove(dx, dy, gesture.base < 0);
    if (!kind) return;
    if (gesture.longPress) clearTimeout(gesture.longPress);
    gesture.longPress = null;
    gesture.mode = kind;
    if (kind === 'other') return;
    if (openRow && openRow !== gesture.row) closeSwipeRow(openRow);
    // Restart from here so the row doesn't jump by the slop distance.
    gesture.startX = event.clientX;
    const { content } = parts(gesture.row);
    try {
      content?.setPointerCapture(event.pointerId);
    } catch {
      // The pointer may already be gone; the drag still works without capture.
    }
    return;
  }
  if (gesture.mode !== 'swipe') return;

  const width = gesture.row.offsetWidth;
  const offset = Math.min(0, Math.max(-width, gesture.base + dx));
  gesture.offset = offset;
  setOffset(gesture.row, offset, true);
  if (releaseOutcome(offset, width, allowsFullSwipe(gesture.row)) === 'delete') {
    gesture.row.dataset.armed = '';
  } else delete gesture.row.dataset.armed;
}

function onPointerUp(event: PointerEvent): void {
  if (event.pointerId === longPressPointerId) {
    longPressPointerId = null;
    suppressNextClick();
    return;
  }
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const ended = endGesture();
  if (!ended || !ended.row.isConnected) return;
  const { row } = ended;

  if (ended.mode === 'pending' && ended.base < 0) {
    // A tap on an open row shuts it instead of opening its sheet.
    closeSwipeRow(row);
    suppressNextClick();
    return;
  }
  if (ended.mode !== 'swipe') return;
  suppressNextClick();

  const outcome = releaseOutcome(ended.offset, row.offsetWidth, allowsFullSwipe(row));
  if (outcome === 'delete') {
    setOffset(row, -row.offsetWidth, false);
    delete row.dataset.open;
    if (openRow === row) openRow = null;
    const id = row.closest<HTMLElement>('[data-transaction-card]')?.dataset.transactionId;
    if (id) document.dispatchEvent(new CustomEvent(SWIPE_DELETE_EVENT, { detail: { id } }));
  } else if (outcome === 'open') {
    open(row);
  } else {
    closeSwipeRow(row);
  }
}

function onPointerCancel(event: PointerEvent): void {
  if (event.pointerId === longPressPointerId) longPressPointerId = null;
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  const ended = endGesture();
  if (ended?.mode !== 'swipe' || !ended.row.isConnected) return;
  if (ended.base < 0) open(ended.row);
  else closeSwipeRow(ended.row);
}

function onClickCapture(event: MouseEvent): void {
  if (Date.now() > suppressClickUntil) return;
  suppressClickUntil = 0;
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function initTransactionSwipe(): void {
  onPageReady((signal) => {
    openRow = null;
    gesture = null;
    document.addEventListener('pointerdown', onPointerDown, { signal });
    document.addEventListener('pointermove', onPointerMove, { signal });
    document.addEventListener('pointerup', onPointerUp, { signal });
    document.addEventListener('pointercancel', onPointerCancel, { signal });
    document.addEventListener('click', onClickCapture, { capture: true, signal });
    // Android opens a context menu on long press; the row's long press means select.
    document.addEventListener(
      'contextmenu',
      (event) => {
        if (
          lastPointerType !== 'mouse' &&
          event.target instanceof Element &&
          event.target.closest('[data-swipe-row]')
        ) {
          event.preventDefault();
        }
      },
      { signal }
    );
    document.addEventListener(
      'scroll',
      () => {
        if (openRow && !gesture) closeSwipeRow(openRow);
      },
      { capture: true, passive: true, signal }
    );
    // A tap on a revealed Edit or Delete hands off to its dialog; shut the row behind it.
    document.addEventListener(
      'click',
      (event) => {
        const action =
          event.target instanceof Element && event.target.closest('[data-swipe-actions] button');
        const row = action ? action.closest<HTMLElement>('[data-swipe-row]') : null;
        if (row) closeSwipeRow(row);
      },
      { signal }
    );
  });
}
