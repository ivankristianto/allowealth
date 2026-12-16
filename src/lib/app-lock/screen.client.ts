import { authClient } from '@/lib/auth/client';
import {
  confirmAppLock,
  onAppLockEvent,
  openAppLockView,
  publishAppLockEvent,
  requireAppLockWorker,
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
  const signOutKey = 'allowealth.app-lock.sign-out-pending';
  let signOutPending = false;
  try {
    signOutPending = sessionStorage.getItem(signOutKey) === '1';
  } catch {
    // In-memory pending sign-out still works until this page is closed.
  }

  function updateSignOutPending(pending: boolean) {
    signOutPending = pending;
    unlock.disabled = pending || !navigator.onLine;
    try {
      if (pending) sessionStorage.setItem(signOutKey, '1');
      else sessionStorage.removeItem(signOutKey);
    } catch {
      // Keep the locked screen active even if storage is restricted.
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
  });
  cancel.addEventListener('click', controller.cancel);
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') controller.cancel();
  });
  async function finishSignOut() {
    if (!signOutPending) return;
    if (!navigator.onLine) {
      status.textContent = 'Reconnect to finish signing out. Your finances are hidden.';
      return;
    }
    try {
      const result = await authClient.signOut({});
      if (result.error) throw new Error('Sign-out failed');
      updateSignOutPending(false);
      location.replace('/login');
    } catch {
      status.textContent = 'Could not sign out. Reconnect and try again.';
    }
  }
  signout.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'signout') return;
    controller.cancel();
    updateSignOutPending(true);
    publishAppLockEvent('lock');
    void finishSignOut();
  });
  window.addEventListener('online', () => void finishSignOut());
  if (signOutPending) void finishSignOut();
}
