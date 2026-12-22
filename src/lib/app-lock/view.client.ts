import {
  appLockRequest,
  onAppLockEvent,
  publishAppLockEvent,
  takeAppLockGrant,
} from './browser.client';
import { APP_LOCK_API, APP_LOCK_GRANT, APP_LOCK_IDLE_MS, APP_LOCK_PAGE } from './protocol';

// With a CSS transition, visibility is still hidden at progress 0, so focus() is ignored there. https://drafts.csswg.org/web-animations-1/#animating-visibility
const FOCUS_RETRY_FRAMES = 30;

interface CoveredFocus {
  element: HTMLElement;
  focusVisible: boolean;
}

function currentFocus(): CoveredFocus | null {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  return { element, focusVisible: element.matches(':focus-visible') };
}

export function initAppLockView() {
  const grant = takeAppLockGrant();
  let shielded = false;
  let navigatingToLock = false;
  let checkGrantedIdle = () => false;
  let coveredFocus: CoveredFocus | null = null;

  function isCovered() {
    const html = document.documentElement;
    return html.hasAttribute('data-app-lock-pending') || html.hasAttribute('data-app-lock-masked');
  }

  function restoreCoveredFocus(framesLeft = FOCUS_RETRY_FRAMES) {
    if (!coveredFocus || isCovered()) return;
    const { element, focusVisible } = coveredFocus;
    const focusedElsewhere = (currentFocus()?.element ?? element) !== element;
    if (element.isConnected && !focusedElsewhere) {
      element.focus({ preventScroll: true, focusVisible });
      const settled = currentFocus() !== null && getComputedStyle(element).visibility === 'visible';
      if (!settled && framesLeft > 0) {
        requestAnimationFrame(() => restoreCoveredFocus(framesLeft - 1));
        return;
      }
    }
    coveredFocus = null;
  }

  function showLocked(navigate = true) {
    if (!shielded) {
      shielded = true;
      const cover = document
        .querySelector<HTMLTemplateElement>('[data-app-lock-cover]')
        ?.content.cloneNode(true);
      document.title = 'Allowealth';
      document.documentElement.dataset.appLockShielded = 'true';
      document.dispatchEvent(new Event('app-lock:shield'));
      document.body.replaceChildren(...(cover ? [cover] : []));
      document.documentElement.removeAttribute('data-app-lock-pending');
      document.documentElement.removeAttribute('data-app-lock-masked');
      navigator.serviceWorker?.controller?.postMessage({ type: 'app-lock-revoke' });
      if (grant)
        void appLockRequest({ operation: 'hide' }, { grant, keepalive: true }).catch(() => {});
    }
    if (navigate && !document.hidden && navigator.onLine) {
      if (!grant) {
        location.replace(APP_LOCK_PAGE);
        return;
      }
      // A reload sends the path and query through the lock middleware even at a fragment URL.
      if (!navigatingToLock) {
        navigatingToLock = true;
        location.reload();
      }
    }
  }

  document.addEventListener('astro:before-swap', (event) => {
    const transition = event as Event & { newDocument: Document; swap: () => void };
    const swap = transition.swap;
    transition.swap = () => {
      if (shielded || checkGrantedIdle()) return;
      const html = document.documentElement;
      const pending = html.hasAttribute('data-app-lock-pending');
      const masked = html.hasAttribute('data-app-lock-masked');
      if (pending || masked) {
        const incoming = transition.newDocument;
        incoming.documentElement.dataset.appLockTitle = incoming.title;
        incoming.documentElement.toggleAttribute('data-app-lock-pending', pending);
        incoming.documentElement.toggleAttribute('data-app-lock-masked', masked);
        incoming.title = 'Allowealth';
      }
      swap.call(transition);
    };
  });

  if (!grant) {
    onAppLockEvent((action) => {
      if (action === 'enabled' || action === 'sign-out') showLocked();
    });
    if (document.querySelector('meta[name="app-lock-check"]')) {
      let sequence = 0;
      function coverPendingView() {
        const html = document.documentElement;
        if (!html.hasAttribute('data-app-lock-pending')) {
          html.dataset.appLockTitle = document.title;
          coveredFocus = currentFocus() ?? coveredFocus;
        }
        html.dataset.appLockPending = 'true';
        document.title = 'Allowealth';
      }
      async function reconcile() {
        if (shielded) return showLocked();
        const current = ++sequence;
        coverPendingView();
        const previousRetry = document.querySelector<HTMLElement>('[data-app-lock-retry]');
        if (previousRetry) previousRetry.hidden = true;
        try {
          const response = await fetch(APP_LOCK_API, {
            cache: 'no-store',
            signal: AbortSignal.timeout(8000),
          });
          const state = response.ok ? ((await response.json()) as { enabled: boolean }) : null;
          if (current !== sequence || document.hidden || shielded) return;
          if (state?.enabled === false) {
            document.title = document.documentElement.dataset.appLockTitle ?? 'Allowealth';
            document.documentElement.removeAttribute('data-app-lock-pending');
            restoreCoveredFocus();
            return;
          }
          if (state?.enabled === true) return showLocked();
          if (response.status === 401) return location.replace('/login');
        } catch {
          // Keep the stale document hidden until the server confirms its state.
        }
        const retry = document.querySelector<HTMLElement>('[data-app-lock-retry]');
        if (retry && current === sequence && !document.hidden && !shielded) {
          coverPendingView();
          retry.hidden = false;
          retry.querySelector('button')?.focus();
        }
      }
      document.addEventListener('click', (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-app-lock-retry] button')
        ) {
          void reconcile();
        }
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          sequence += 1;
          coverPendingView();
        } else {
          void reconcile();
        }
      });
      window.addEventListener('pagehide', () => {
        coverPendingView();
      });
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) void reconcile();
      });
      window.addEventListener('online', () => void reconcile());
      if (!document.hidden) void reconcile();
    }
    return;
  }

  const viewGrant = grant;
  let deadline = Date.now() + APP_LOCK_IDLE_MS;
  let idleTimer: ReturnType<typeof setTimeout>;
  let activityTimer: ReturnType<typeof setTimeout> | undefined;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
  let activityRequest: Promise<void> | undefined;
  let lastActivitySent = -Infinity;
  let workerReady = false;
  let resumeSequence = 0;

  function lockView(navigate = true) {
    clearTimeout(idleTimer);
    clearTimeout(activityTimer);
    clearTimeout(resumeTimer);
    showLocked(navigate);
  }

  checkGrantedIdle = () => {
    if (shielded) return true;
    if (Date.now() < deadline) return false;
    lockView();
    return true;
  };

  function scheduleIdleCheck() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => {
        if (!checkGrantedIdle()) scheduleIdleCheck();
      },
      Math.max(0, deadline - Date.now())
    );
  }

  function sendActivity() {
    if (checkGrantedIdle()) return;
    clearTimeout(activityTimer);
    activityTimer = undefined;
    lastActivitySent = Date.now();
    const request = appLockRequest(
      { operation: 'activity' },
      { grant, keepalive: true, signal: AbortSignal.timeout(8000) }
    )
      .then((response) => {
        if (grantRejected(response)) lockView();
        else if (!response.ok && activityRequest === request) retryResume();
      })
      .catch(() => {
        if (activityRequest === request) retryResume();
      });
    activityRequest = request;
  }

  function grantRejected(response: Response) {
    return response.status === 401 || response.status === 403 || response.status === 423;
  }

  function retryResume() {
    if (checkGrantedIdle()) return;
    mask();
    if (!document.hidden && navigator.onLine) {
      resumeTimer ??= setTimeout(() => void resume(), 2000);
    }
  }

  function mask() {
    const html = document.documentElement;
    if (!html.hasAttribute('data-app-lock-masked')) {
      html.dataset.appLockTitle = document.title;
      coveredFocus = currentFocus() ?? coveredFocus;
      html.dataset.appLockMasked = 'true';
      document.title = 'Allowealth';
    }
  }

  async function resume() {
    clearTimeout(resumeTimer);
    resumeTimer = undefined;
    if (shielded) return showLocked();
    if (checkGrantedIdle() || !workerReady || document.hidden || !navigator.onLine) return;
    const current = ++resumeSequence;
    try {
      await activityRequest;
      if (current !== resumeSequence || document.hidden || checkGrantedIdle()) return;
      const response = await fetch(APP_LOCK_API, {
        headers: { [APP_LOCK_GRANT]: viewGrant },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (current !== resumeSequence || document.hidden || checkGrantedIdle()) return;
      if (grantRejected(response)) return lockView();
      if (!response.ok) return retryResume();
      clearTimeout(resumeTimer);
      resumeTimer = undefined;
      const html = document.documentElement;
      document.title = html.dataset.appLockTitle ?? document.title;
      html.removeAttribute('data-app-lock-title');
      html.removeAttribute('data-app-lock-masked');
      html.removeAttribute('data-app-lock-pending');
      restoreCoveredFocus();
    } catch {
      if (current === resumeSequence) retryResume();
    }
  }

  onAppLockEvent((action) => {
    if (action === 'lock' || action === 'enabled' || action === 'disabled' || action === 'sign-out')
      lockView();
  });
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'app-lock-required') lockView();
  });
  navigator.serviceWorker?.addEventListener('controllerchange', () => lockView());
  document.addEventListener('visibilitychange', () => {
    if (shielded) {
      showLocked();
    } else if (document.hidden) {
      mask();
      resumeSequence++;
      clearTimeout(resumeTimer);
      resumeTimer = undefined;
      if (activityTimer !== undefined) sendActivity();
    } else {
      void resume();
    }
  });
  window.addEventListener('pagehide', () => lockView(false));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) lockView();
  });
  window.addEventListener('focus', () => {
    if (!document.hidden) checkGrantedIdle();
  });
  window.addEventListener('offline', () => {
    resumeSequence++;
    retryResume();
  });
  window.addEventListener('online', () => void resume());
  for (const type of ['pointerdown', 'keydown', 'wheel', 'input', 'click']) {
    document.addEventListener(
      type,
      (event) => {
        if (!event.isTrusted || document.hidden || checkGrantedIdle()) return;
        if (document.documentElement.hasAttribute('data-app-lock-masked')) return;
        deadline = Date.now() + APP_LOCK_IDLE_MS;
        scheduleIdleCheck();
        navigator.serviceWorker?.controller?.postMessage({ type: 'app-lock-grant', grant });
        const wait = 1000 - (Date.now() - lastActivitySent);
        if (wait <= 0) sendActivity();
        else activityTimer ??= setTimeout(sendActivity, wait);
      },
      { capture: true, passive: true }
    );
  }
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-app-lock-now]')) {
      publishAppLockEvent('lock');
      void appLockRequest({ operation: 'lock' }, { grant, keepalive: true }).catch(() => {});
      lockView();
    }
  });
  scheduleIdleCheck();

  const worker = navigator.serviceWorker?.controller;
  if (!worker || shielded) return lockView();
  if (document.hidden) mask();
  const acknowledgement = new MessageChannel();
  const timeout = window.setTimeout(() => lockView(), 2000);
  acknowledgement.port1.onmessage = () => {
    clearTimeout(timeout);
    acknowledgement.port1.close();
    workerReady = true;
    if (!shielded && !document.hidden) void resume();
  };
  worker.postMessage({ type: 'app-lock-grant', grant }, [acknowledgement.port2]);
}
