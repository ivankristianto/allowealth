export type AppLockVerification = 'verified' | 'cancelled' | 'unavailable' | 'expired';
export type AppLockView = 'open' | 'locked' | 'background' | 'expired';

interface AppLockOptions {
  verify?(signal: AbortSignal): Promise<AppLockVerification>;
  render(view: AppLockView, status: string, pending: boolean): void;
}

export function createAppLock(options: AppLockOptions) {
  let view: AppLockView = 'locked';
  let pending: AbortController | undefined;

  function render(next: AppLockView, status = '') {
    view = next;
    options.render(next, status, Boolean(pending));
  }

  function lock(next: AppLockView = document.hidden ? 'background' : 'locked') {
    if (view === 'expired') return;
    pending?.abort();
    pending = undefined;
    render(next);
  }

  function onVisibility() {
    if (view === 'expired') return;
    if (document.hidden && view !== 'background') {
      // A platform passkey prompt can hide the page while verification is pending.
      render('background');
    } else if (!document.hidden && view === 'background') {
      render('locked');
    }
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
  window.addEventListener('offline', () => {
    cancel();
    lock();
  });
  window.addEventListener('online', () => render(view));
  render(document.hidden ? 'background' : view);

  return {
    verify,
    cancel,
    relockFromSibling: () => lock(),
  };
}
