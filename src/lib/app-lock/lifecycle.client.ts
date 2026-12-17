import { APP_LOCK_IDLE_MS } from './protocol';

export type AppLockVerification = 'verified' | 'cancelled' | 'unavailable' | 'expired';
export type AppLockView = 'open' | 'locked' | 'background' | 'expired';

interface AppLockOptions {
  initiallyUnlocked?: boolean;
  verify?(signal: AbortSignal): Promise<AppLockVerification>;
  render(view: AppLockView, status: string, pending: boolean): void;
  publishLock?(): void;
  onActivity?(): void;
}

export function createAppLock(options: AppLockOptions) {
  let view: AppLockView = options.initiallyUnlocked ? 'open' : 'locked';
  let pending: AbortController | undefined;
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function render(next: AppLockView, status = '') {
    view = next;
    options.render(next, status, Boolean(pending));
  }

  function lock(next: AppLockView = document.hidden ? 'background' : 'locked') {
    if (view === 'expired') return;
    pending?.abort();
    pending = undefined;
    clearTimeout(timer);
    render(next);
  }

  function checkIdle() {
    if (view === 'open' && performance.now() >= deadline) lock();
  }

  function resetIdle() {
    if (view !== 'open' || document.hidden) return;
    clearTimeout(timer);
    deadline = performance.now() + APP_LOCK_IDLE_MS;
    timer = setTimeout(checkIdle, APP_LOCK_IDLE_MS);
  }

  function onVisibility() {
    if (view === 'expired') return;
    if (document.hidden && view !== 'background') {
      clearTimeout(timer);
      // A platform passkey prompt can hide the page while verification is pending.
      render('background');
    } else if (!document.hidden && view === 'background') {
      render('locked');
    } else {
      checkIdle();
    }
  }

  function activity(event: Event) {
    if (!event.isTrusted) return;
    checkIdle();
    if (view === 'open') options.onActivity?.();
    resetIdle();
  }

  async function verify() {
    if (!options.verify || pending || document.hidden || view !== 'locked') return;
    if (!navigator.onLine) {
      render(view, 'Reconnect to the internet and try again.');
      return;
    }
    const attempt = new AbortController();
    pending = attempt;
    render(view, 'Waiting for passkey confirmation.');
    let result: AppLockVerification = 'unavailable';
    try {
      result = await options.verify(attempt.signal);
    } catch {
      // A failed handoff leaves the privacy state in place.
    }
    if (pending !== attempt) return;
    pending = undefined;
    if (result === 'expired') {
      clearTimeout(timer);
      render('expired', 'Your session expired. Sign in again to continue.');
    } else if (result !== 'verified') {
      render(
        view,
        result === 'cancelled'
          ? 'Passkey confirmation cancelled.'
          : 'Could not verify your passkey. Try again.'
      );
    } else if (document.hidden || !navigator.onLine) {
      render(document.hidden ? 'background' : 'locked', 'Return online and try again.');
    } else {
      render('open');
      resetIdle();
    }
  }

  function cancel() {
    if (!pending) return;
    pending.abort();
    pending = undefined;
    render(view, 'Passkey confirmation cancelled.');
  }

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', () => lock('background'));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) lock();
  });
  for (const event of ['keydown', 'pointerdown', 'wheel']) {
    document.addEventListener(event, activity, { passive: true });
  }
  window.addEventListener('offline', () => {
    cancel();
    lock();
  });
  window.addEventListener('online', () => render(view));
  render(document.hidden ? 'background' : view);
  resetIdle();

  return {
    verify,
    cancel,
    lock() {
      lock();
      options.publishLock?.();
    },
    relockFromSibling: () => lock(),
  };
}
