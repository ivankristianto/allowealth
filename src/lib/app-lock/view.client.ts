import {
  appLockRequest,
  onAppLockEvent,
  publishAppLockEvent,
  takeAppLockGrant,
} from './browser.client';
import { createAppLock } from './lifecycle.client';
import { APP_LOCK_API, APP_LOCK_PAGE } from './protocol';

export function initAppLockView() {
  const grant = takeAppLockGrant();
  let shielded = false;
  let lastPing = 0;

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
      navigator.serviceWorker?.controller?.postMessage({ type: 'app-lock-revoke' });
      if (grant)
        void appLockRequest({ operation: 'hide' }, { grant, keepalive: true }).catch(() => {});
    }
    if (navigate && !document.hidden && navigator.onLine) location.replace(APP_LOCK_PAGE);
  }

  document.addEventListener('astro:before-swap', (event) => {
    const transition = event as Event & { newDocument: Document; swap: () => void };
    const swap = transition.swap;
    transition.swap = () => {
      if (shielded) return;
      if (document.documentElement.hasAttribute('data-app-lock-pending')) {
        const incoming = transition.newDocument;
        incoming.documentElement.dataset.appLockTitle = incoming.title;
        incoming.documentElement.dataset.appLockPending = 'true';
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

  const controller = createAppLock({
    initiallyUnlocked: true,
    render(view) {
      if (view !== 'open') showLocked(view !== 'background');
    },
    publishLock() {
      publishAppLockEvent('lock');
      void appLockRequest({ operation: 'lock' }, { grant, keepalive: true }).catch(() => {});
    },
    onActivity() {
      navigator.serviceWorker?.controller?.postMessage({ type: 'app-lock-grant', grant });
      if (performance.now() - lastPing < 8000) return;
      lastPing = performance.now();
      void appLockRequest({ operation: 'activity' }, { grant })
        .then((response) => {
          if (!response.ok) controller.relockFromSibling();
        })
        .catch(() => controller.relockFromSibling());
    },
  });
  onAppLockEvent((action) => {
    if (action === 'lock' || action === 'enabled' || action === 'disabled' || action === 'sign-out')
      controller.relockFromSibling();
  });
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'app-lock-required') controller.relockFromSibling();
  });
  navigator.serviceWorker?.addEventListener('controllerchange', () =>
    controller.relockFromSibling()
  );
  window.addEventListener('online', () => {
    if (shielded) showLocked();
  });
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-app-lock-now]'))
      controller.lock();
  });

  const worker = navigator.serviceWorker?.controller;
  if (!worker || shielded) {
    showLocked();
    return;
  }
  const acknowledgement = new MessageChannel();
  const timeout = window.setTimeout(() => showLocked(), 2000);
  acknowledgement.port1.onmessage = () => {
    clearTimeout(timeout);
    acknowledgement.port1.close();
    if (!shielded && !document.hidden)
      document.documentElement.removeAttribute('data-app-lock-pending');
  };
  worker.postMessage({ type: 'app-lock-grant', grant }, [acknowledgement.port2]);
}
