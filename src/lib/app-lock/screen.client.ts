import { authClient } from '@/lib/auth/client';
import { forgetStoredCalculators } from '@/lib/calculators/forget-stored.client';
import {
  confirmAppLock,
  appLockRequest,
  isAppLockSignOutPending,
  onAppLockEvent,
  openAppLockView,
  publishAppLockEvent,
  requireAppLockWorker,
  setAppLockSignOutPending,
} from './browser.client';
import { createAppLock } from './lifecycle.client';

const root = document.querySelector<HTMLElement>('[data-app-lock]');
if (root?.dataset.activeSession === 'true') {
  const heading = root.querySelector<HTMLElement>('[data-app-lock-heading]')!;
  const description = root.querySelector<HTMLElement>('[data-app-lock-description]')!;
  const unlock = root.querySelector<HTMLButtonElement>('[data-app-lock-unlock]')!;
  const cancel = root.querySelector<HTMLButtonElement>('[data-app-lock-cancel]')!;
  const signout = root.querySelector<HTMLButtonElement>('[data-app-lock-signout]')!;
  const signin = root.querySelector<HTMLAnchorElement>('[data-app-lock-signin]')!;
  const status = root.querySelector<HTMLElement>('[data-app-lock-status]')!;
  const dialog = document.querySelector<HTMLDialogElement>('[data-app-lock-signout-dialog]')!;
  let ticket: string | undefined;
  let target: string | undefined;
  const manage = root.dataset.manage === 'true';
  let disabledLock = false;
  const signOutIntent = root.dataset.signOutIntent ?? '';
  let signOutPending = isAppLockSignOutPending(signOutIntent);
  let signingOut = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function updateSignOutPending(pending: boolean) {
    signOutPending = pending;
    unlock.disabled = pending || !navigator.onLine;
    if (pending || isAppLockSignOutPending(signOutIntent)) {
      setAppLockSignOutPending(pending ? signOutIntent : '');
    }
  }

  const controller = createAppLock({
    render(view, message, pending) {
      const wasPending = !cancel.hidden;
      const expired = view === 'expired';
      heading.textContent = expired ? 'Session expired' : 'Allowealth is locked';
      description.textContent = expired
        ? 'Sign in again to continue.'
        : navigator.onLine
          ? 'Unlock with your passkey to see your finances.'
          : 'You’re offline. Reconnect to unlock with your passkey.';
      unlock.hidden = signout.hidden = expired;
      signin.hidden = !expired;
      cancel.hidden = !pending;
      unlock.disabled = pending || signOutPending || !navigator.onLine;
      status.textContent = signOutPending
        ? navigator.onLine
          ? 'Sign-out pending. Your finances are hidden.'
          : 'Reconnect to finish signing out. Your finances are hidden.'
        : message;
      if (pending && !wasPending && !document.hidden) cancel.focus();
      if (expired) heading.focus();
      else if (!pending && wasPending && view === 'locked' && !unlock.disabled) unlock.focus();
      if (view === 'open' && disabledLock) {
        publishAppLockEvent('disabled');
        location.replace('/settings/security');
      } else if (view === 'open' && ticket) {
        openAppLockView(ticket, target);
      }
    },
    async verify(signal) {
      if (isAppLockSignOutPending(signOutIntent)) return 'unavailable';
      ticket = undefined;
      if (!(await requireAppLockWorker())) return 'unavailable';
      const result = await confirmAppLock(manage ? 'disable' : 'unlock', signal);
      ticket = result.ticket;
      target = result.target;
      disabledLock = manage && result.status === 'verified';
      return result.status;
    },
  });
  unlock.addEventListener('click', () => void controller.verify());
  onAppLockEvent((action) => {
    if (action === 'lock') controller.relockFromSibling();
    if (action === 'sign-out') {
      signOutPending = isAppLockSignOutPending(signOutIntent);
      controller.relockFromSibling();
      void finishSignOut();
    }
  });
  cancel.addEventListener('click', controller.cancel);
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') controller.cancel();
  });
  async function finishSignOut() {
    clearTimeout(retry);
    signOutPending = isAppLockSignOutPending(signOutIntent);
    if (!signOutPending || signingOut) return;
    if (!navigator.onLine) {
      status.textContent = 'Reconnect to finish signing out. Your finances are hidden.';
      return;
    }
    signingOut = true;
    try {
      const result = await appLockRequest({ operation: 'sign-out' });
      if (!result.ok) throw new Error('Sign-out failed');
      updateSignOutPending(false);
      forgetStoredCalculators();
      location.replace('/login');
    } catch {
      status.textContent = 'Could not sign out. Reconnect and try again.';
      retry = setTimeout(() => void finishSignOut(), 5000);
    } finally {
      signingOut = false;
    }
  }
  signout.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'signout') return;
    controller.cancel();
    updateSignOutPending(true);
    publishAppLockEvent('sign-out');
    void finishSignOut();
  });
  window.addEventListener('online', () => void finishSignOut());
  root
    .querySelector<HTMLButtonElement>('[data-app-lock-recover]')
    ?.addEventListener('click', async (event) => {
      if (!navigator.onLine || isAppLockSignOutPending(signOutIntent)) return;
      const control = event.currentTarget as HTMLButtonElement;
      control.disabled = true;
      controller.cancel();
      try {
        if (root.dataset.recover === 'true') {
          const result = await authClient.passkey.addPasskey();
          if (result.error) throw new Error('Recovery verification did not complete');
          location.replace('/app-lock');
        } else {
          const response = await appLockRequest({ operation: 'recovery' });
          if (!response.ok) throw new Error('Recovery unavailable');
          updateSignOutPending(true);
          publishAppLockEvent('sign-out');
          await finishSignOut();
        }
      } catch {
        status.textContent = 'Could not continue recovery. Try again.';
      } finally {
        control.disabled = false;
      }
    });
  if (signOutPending) void finishSignOut();
  root
    .querySelector<HTMLButtonElement>('[data-app-lock-recovery-disable]')
    ?.addEventListener('click', async (event) => {
      const control = event.currentTarget as HTMLButtonElement;
      control.disabled = true;
      try {
        const response = await appLockRequest({ operation: 'recovery-disable' });
        if (!response.ok) throw new Error('Recovery unavailable');
        publishAppLockEvent('disabled');
        location.replace('/settings/security');
      } catch {
        status.textContent = 'Could not turn off App Lock. Sign in again to recover.';
        control.disabled = false;
      }
    });
}
