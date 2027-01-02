import { onPageReady } from '@/lib/page-lifecycle.client';
import { APP_LOCK_PAGE } from './protocol';
import {
  confirmAppLock,
  isInstalledApp,
  publishAppLockEvent,
  requireAppLockWorker,
  takeAppLockGrant,
} from './browser.client';

onPageReady((signal) => {
  const section = document.querySelector<HTMLElement>('[data-app-lock-setting]');
  if (!section) return;
  const enabled = section.dataset.enabled === 'true';
  if (!enabled && !isInstalledApp()) return;
  section.hidden = false;

  const submit = section.querySelector<HTMLButtonElement>('[data-app-lock-toggle]')!;
  const cancel = section.querySelector<HTMLButtonElement>('[data-app-lock-setting-cancel]')!;
  const status = section.querySelector<HTMLElement>('[data-app-lock-setting-status]')!;
  let attempt: AbortController | undefined;
  cancel.addEventListener('click', () => attempt?.abort(), { signal });
  submit.addEventListener(
    'click',
    async () => {
      if (enabled) {
        location.assign(APP_LOCK_PAGE + '?manage=1');
        return;
      }
      if (attempt) return;
      const controller = new AbortController();
      attempt = controller;
      const abort = () => controller.abort();
      signal.addEventListener('abort', abort, { once: true });
      submit.disabled = true;
      cancel.hidden = false;
      cancel.focus();
      status.textContent = 'Waiting for passkey confirmation.';
      try {
        if (!navigator.onLine || !(await requireAppLockWorker())) {
          status.textContent = 'App lock needs a supported browser and an internet connection.';
          return;
        }
        const result = await confirmAppLock('enable', controller.signal, takeAppLockGrant());
        if (result.status === 'verified') {
          document.documentElement.dataset.appLockPending = 'true';
          publishAppLockEvent('enabled');
          location.replace(APP_LOCK_PAGE);
          return;
        }
        status.textContent =
          result.status === 'cancelled'
            ? 'Passkey confirmation cancelled.'
            : 'Could not verify your passkey. Check your connection and available passkeys, then try again.';
      } catch {
        status.textContent = 'App lock is unavailable in this browser.';
      } finally {
        attempt = undefined;
        signal.removeEventListener('abort', abort);
        const moveFocus = document.activeElement === cancel;
        cancel.hidden = true;
        submit.disabled = false;
        if (moveFocus) submit.focus();
      }
    },
    { signal }
  );
});
