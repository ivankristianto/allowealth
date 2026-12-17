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

  if (!grant) {
    onAppLockEvent((action) => {
      if (action === 'enabled' || action === 'sign-out') showLocked();
    });
    document.addEventListener('visibilitychange', () => {
      if (shielded) showLocked();
    });
    if (document.querySelector('meta[name="app-lock-check"]')) {
      async function reconcile() {
        document.documentElement.dataset.appLockPending = 'true';
        try {
          const response = await fetch(APP_LOCK_API, { cache: 'no-store' });
          const state = response.ok ? ((await response.json()) as { enabled: boolean }) : null;
          if (state?.enabled === false && !shielded) {
            document.documentElement.removeAttribute('data-app-lock-pending');
            return;
          }
        } catch {
          // The stale document stays hidden until the server can confirm its state.
        }
        showLocked();
      }
      window.addEventListener('pagehide', () => {
        document.documentElement.dataset.appLockPending = 'true';
      });
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) void reconcile();
      });
      window.addEventListener('online', () => {
        if (shielded) showLocked();
      });
      void reconcile();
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
  document.addEventListener('astro:before-swap', (event) => {
    if (shielded) (event as Event & { swap: () => void }).swap = () => {};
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
