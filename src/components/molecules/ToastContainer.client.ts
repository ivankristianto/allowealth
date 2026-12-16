import { animate } from 'motion/mini';
import { TOAST_ANIMATION_CONFIG } from '@/lib/animations';
import {
  toasts,
  expiringToastId,
  pauseToast,
  removeToast,
  resumeToast,
  type ToastMessage,
} from '@/lib/stores/toastStore';

// Track rendered toasts for efficient DOM updates
const renderedToasts = new Map<string, HTMLElement>();
const toastAnimations = new Map<HTMLElement, ReturnType<typeof animate>>();
const dismissing = new Set<string>();

// Track focused elements for restoration - only restore on MANUAL dismiss
// Map toast ID to focused element so we can clean up on auto-dismiss
const focusRestoreMap = new Map<string, HTMLElement>();

// Store unsubscribe function for cleanup
let unsubscribeFromToasts: (() => void) | null = null;

// Store document event listener abort controllers for cleanup
let afterSwapAbortController: AbortController | null = null;
let beforeSwapAbortController: AbortController | null = null;

// Check if user prefers reduced motion for accessibility
// Use MediaQueryList object to enable dynamic preference changes
let motionQuery: MediaQueryList | null = null;

// Alert variant class for the toast type
function getAlertClass(type: string): string {
  const typeClasses: Record<string, string> = {
    success: 'alert-success',
    error: 'alert-danger',
    warning: 'alert-warning',
    info: 'alert-info',
  };
  return typeClasses[type] || 'alert-info';
}

// Announce toast to screen readers via separate aria-live regions
function announceToast(message: string, type: string): void {
  const container = document.getElementById('toast-container');
  const announcerId = type === 'error' ? '#toast-announcer-assertive' : '#toast-announcer-polite';
  const announcer = container?.querySelector(announcerId) as HTMLElement;
  if (!announcer) return;

  announcer.textContent = message;

  // Clear after announcement to prevent re-announcement
  setTimeout(() => {
    announcer.textContent = '';
  }, 1000);
}

// Listen for runtime motion preference changes
function handleMotionPreferenceChange(): void {
  if (motionQuery?.matches) toastAnimations.forEach((animation) => animation.complete());
}

// WCAG 2.2.1: a timed toast waits while the pointer is on it or focus is inside it
function pauseWhileInUse(id: string, toastEl: HTMLElement): void {
  let hovered = false;
  let focused = false;
  const sync = () => (hovered || focused ? pauseToast(id) : resumeToast(id));
  // Not pointerenter: Chrome fires it when a toast appears under a still cursor
  toastEl.addEventListener('pointermove', () => {
    if (hovered) return;
    hovered = true;
    sync();
  });
  toastEl.addEventListener('pointerleave', () => {
    hovered = false;
    sync();
  });
  toastEl.addEventListener('focusin', () => {
    focused = true;
    sync();
  });
  toastEl.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && toastEl.contains(event.relatedTarget)) return;
    focused = false;
    sync();
  });
}

// Create toast element with Motion enter animation (using shared config from @/lib/animations/toast.ts)
function createToastElement(toast: ToastMessage): HTMLElement {
  const container = document.getElementById('toast-container');

  // Capture currently focused element BEFORE toast appears
  // Only if it's not already focused on a toast element
  const currentFocus = document.activeElement as HTMLElement;
  if (currentFocus && currentFocus !== document.body && !currentFocus.closest('#toast-container')) {
    focusRestoreMap.set(toast.id, currentFocus);
  }

  const toastEl = document.createElement('div');
  toastEl.className = `alert shadow-lg gap-2 ${getAlertClass(toast.type)}`;
  toastEl.id = `toast-${toast.id}`;
  toastEl.setAttribute('data-testid', `toast-${toast.type}`);

  // Message span
  const messageSpan = document.createElement('span');
  messageSpan.textContent = toast.message;
  toastEl.appendChild(messageSpan);

  if (toast.action) {
    const { label, onAction } = toast.action;
    const actionButton = document.createElement('button');
    actionButton.type = 'button';
    // Underlined text reads as a control on every alert colour (a ghost button would not)
    actionButton.className = 'min-h-11 shrink-0 rounded-lg px-2 font-bold underline';
    actionButton.textContent = label;
    actionButton.setAttribute('data-toast-action', '');
    actionButton.addEventListener('click', () => {
      if (dismissing.has(toast.id)) return;
      onAction();
      void dismissToast(toast.id, toastEl, true);
    });
    toastEl.appendChild(actionButton);
  }

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'min-h-11 shrink-0 rounded-lg px-2 font-bold underline outline-current';
  closeButton.textContent = 'Dismiss';
  closeButton.setAttribute('aria-label', 'Dismiss notification');
  closeButton.addEventListener('click', () => void dismissToast(toast.id, toastEl, true));

  toastEl.appendChild(closeButton);
  toastEl.addEventListener('focusin', (event) => {
    const previous = event.relatedTarget;
    if (previous instanceof HTMLElement && !previous.closest('#toast-container')) {
      focusRestoreMap.set(toast.id, previous);
    }
  });
  pauseWhileInUse(toast.id, toastEl);

  // Announce toast to screen readers
  announceToast(toast.message, toast.type);

  // Append to DOM first, then trigger enter animation
  if (container) {
    container.appendChild(toastEl);
  }

  // Enter animation (using shared config from @/lib/animations/toast.ts)
  // Skip animation if user prefers reduced motion
  if (!motionQuery?.matches) {
    const entry = animate(
      toastEl,
      { opacity: [0, 1], transform: ['translateY(-10px) scale(0.98)', 'none'] },
      TOAST_ANIMATION_CONFIG.enter
    );
    toastAnimations.set(toastEl, entry);
    void entry.finished.then(() => {
      if (toastAnimations.get(toastEl) !== entry) return;
      toastAnimations.delete(toastEl);
      toastEl.style.removeProperty('opacity');
      toastEl.style.removeProperty('transform');
    });
  }

  return toastEl;
}

function removeToastElement(id: string, element: HTMLElement): void {
  toastAnimations.get(element)?.cancel();
  toastAnimations.delete(element);
  renderedToasts.delete(id);
  focusRestoreMap.delete(id);
  dismissing.delete(id);
  element.remove();
}

async function dismissToast(id: string, element: HTMLElement, manual: boolean): Promise<void> {
  if (dismissing.has(id)) return;
  dismissing.add(id);
  if (manual) removeToast(id);

  if (!motionQuery?.matches) {
    // Mini resolves null from the current value, including a partially entered toast.
    const exit = animate(
      element,
      { opacity: [null, 0], transform: [null, 'translateY(-6px)'] },
      TOAST_ANIMATION_CONFIG.exit
    );
    toastAnimations.set(element, exit);
    await exit.finished;
  }

  if (renderedToasts.get(id) !== element) return;
  const restoreFocus = focusRestoreMap.get(id);
  const focusedToast = element.contains(document.activeElement);
  removeToastElement(id, element);
  if (manual && focusedToast && restoreFocus?.isConnected) {
    restoreFocus.focus({ preventScroll: true });
  }
}

// Reconcile DOM based on store state
function reconcileDOM(currentToasts: readonly ToastMessage[]): void {
  const currentIds = new Set(currentToasts.map((t) => t.id));
  const renderedIds = new Set(renderedToasts.keys());

  // Remove toasts that are no longer in store
  for (const id of renderedIds) {
    if (!currentIds.has(id) && !dismissing.has(id)) {
      const element = renderedToasts.get(id);
      if (!element) continue;
      if (expiringToastId.get() === id) void dismissToast(id, element, false);
      else removeToastElement(id, element);
    }
  }

  // Add new toasts
  for (const toast of currentToasts) {
    if (!renderedToasts.has(toast.id)) {
      const element = createToastElement(toast);
      renderedToasts.set(toast.id, element);
    }
  }
}

// Track if after-swap listener is registered (persist across cleanups)
let isAfterSwapListenerRegistered = false;

// Initialize toast system
function initToastSystem(): void {
  // Clean up any existing subscription first (but keep after-swap listener)
  cleanupToastSystem();

  // Initialize motion preference
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', handleMotionPreferenceChange);

  // Subscribe to toast store changes
  unsubscribeFromToasts = toasts.subscribe((currentToasts) => {
    reconcileDOM(currentToasts);
  });

  // Register after-swap listener once (persist for session lifetime)
  if (!isAfterSwapListenerRegistered) {
    afterSwapAbortController = new AbortController();
    document.addEventListener('astro:after-swap', initToastSystem, {
      signal: afterSwapAbortController.signal,
    });
    isAfterSwapListenerRegistered = true;
  }

  // Register before-swap listener (cleaned up and re-registered each time)
  beforeSwapAbortController = new AbortController();
  document.addEventListener('astro:before-swap', cleanupToastSystem, {
    signal: beforeSwapAbortController.signal,
  });
}

// Cleanup toast system (for view transitions)
function cleanupToastSystem(): void {
  if (unsubscribeFromToasts) {
    unsubscribeFromToasts();
    unsubscribeFromToasts = null;
  }

  if (motionQuery) {
    motionQuery.removeEventListener('change', handleMotionPreferenceChange);
    motionQuery = null;
  }

  // Abort only the before-swap listener (after-swap persists)
  if (beforeSwapAbortController) {
    beforeSwapAbortController.abort();
    beforeSwapAbortController = null;
  }

  // Clear all rendered toasts from DOM; a removed toast never sees the pointer leave
  for (const [id, element] of renderedToasts) {
    resumeToast(id);
    removeToastElement(id, element);
  }
}

// Initialize on first load
initToastSystem();
