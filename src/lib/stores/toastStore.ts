import { atom } from 'nanostores';

/**
 * Generate a unique ID with fallback for non-secure contexts.
 * crypto.randomUUID() requires HTTPS; this provides a fallback for localhost HTTP.
 */
function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for non-secure contexts
  return `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 11)}`;
}

export type ToastType = 'success' | 'error' | 'warning' | 'info';

/** One button beside the message, such as Undo; choosing it also dismisses the toast. */
export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
  duration: number;
  action?: ToastAction;
}

export interface ToastOptions {
  duration?: number;
  action?: ToastAction;
  /** Told when the timer pauses (true) and resumes (false), so work tied to the toast can wait too. */
  onPauseChange?: (paused: boolean) => void;
}

const MAX_VISIBLE_TOASTS = 5;
// Work held by a paused toast, such as an Undo's deferred DELETE, must not wait forever
export const MAX_TOAST_PAUSE_MS = 120_000;

interface ToastTimer {
  /** Null while paused */
  timeout: ReturnType<typeof setTimeout> | null;
  endsAt: number;
  remainingMs: number;
  pauseBudgetMs: number;
  pausedAt: number;
  pauseCap: ReturnType<typeof setTimeout> | null;
  onPauseChange?: (paused: boolean) => void;
}

const timers = new Map<string, ToastTimer>();

export const toasts = atom<ToastMessage[]>([]);
export const exitingToastId = atom<string | null>(null);

export function addToast(
  message: string,
  type: ToastType = 'info',
  options?: ToastOptions
): string {
  const id = generateId();
  const duration = options?.duration ?? getDefaultDuration(type);

  const toast: ToastMessage = { id, message, type, duration, action: options?.action };

  const currentToasts = toasts.get();
  const kept = currentToasts.slice(-MAX_VISIBLE_TOASTS + 1);
  // A pushed-out toast can't be hovered again, so it must not stay paused
  currentToasts.slice(0, currentToasts.length - kept.length).forEach((old) => stopTimer(old.id));
  toasts.set([...kept, toast]);

  if (duration > 0) {
    timers.set(id, {
      timeout: null,
      endsAt: 0,
      remainingMs: duration,
      pauseBudgetMs: MAX_TOAST_PAUSE_MS,
      pausedAt: 0,
      pauseCap: null,
      onPauseChange: options?.onPauseChange,
    });
    startTimer(id);
  }

  return id;
}

function startTimer(id: string): void {
  const timer = timers.get(id);
  if (!timer) return;
  timer.endsAt = Date.now() + timer.remainingMs;
  timer.timeout = setTimeout(() => removeToast(id, { animate: true }), timer.remainingMs);
}

/** Drops the timer; a paused one is resumed first so whatever waits on it carries on. */
function stopTimer(id: string): void {
  const timer = timers.get(id);
  if (!timer) return;
  timers.delete(id);
  if (timer.pauseCap !== null) clearTimeout(timer.pauseCap);
  if (timer.timeout === null) timer.onPauseChange?.(false);
  else clearTimeout(timer.timeout);
}

/** Holds a toast's dismiss timer while it is hovered or focused (WCAG 2.2.1), up to a cap. */
export function pauseToast(id: string): void {
  const timer = timers.get(id);
  if (!timer || timer.timeout === null || timer.pauseBudgetMs <= 0) return;
  clearTimeout(timer.timeout);
  timer.timeout = null;
  timer.remainingMs = Math.max(0, timer.endsAt - Date.now());
  timer.pausedAt = Date.now();
  timer.pauseCap = setTimeout(() => resumeToast(id), timer.pauseBudgetMs);
  timer.onPauseChange?.(true);
}

export function resumeToast(id: string): void {
  const timer = timers.get(id);
  if (!timer || timer.timeout !== null) return;
  if (timer.pauseCap !== null) clearTimeout(timer.pauseCap);
  timer.pauseCap = null;
  timer.pauseBudgetMs -= Date.now() - timer.pausedAt;
  startTimer(id);
  timer.onPauseChange?.(false);
}

export function removeToast(id: string, options?: { animate?: boolean }): void {
  stopTimer(id);
  const currentToasts = toasts.get();
  const filteredToasts = currentToasts.filter((t) => t.id !== id);
  if (!options?.animate) {
    toasts.set(filteredToasts);
    return;
  }

  const previous = exitingToastId.get();
  exitingToastId.set(id);
  try {
    toasts.set(filteredToasts);
  } finally {
    exitingToastId.set(previous);
  }
}

/**
 * Clear all toasts and cancel all pending timeouts.
 * Call this when navigating away from a page to prevent memory leaks.
 */
export function clearAllToasts(): void {
  for (const id of [...timers.keys()]) stopTimer(id);
  toasts.set([]);
}

function getDefaultDuration(type: ToastType): number {
  return type === 'error' ? 0 : 5000;
}
