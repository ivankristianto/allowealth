import { authClient } from '@/lib/auth/client';
import { setButtonLoading } from '@/lib/client-utils';
import { logSecurityActivity } from '@/lib/security-activity.client';
import { addToast } from '@/lib/stores/toastStore';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { attachPasskeyRename } from './security-passkey-rename.client';

let controller: AbortController | null = null;
let deleteController: AbortController | null = null;

function isCancellationError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return lower.includes('cancel') || lower.includes('abort') || lower.includes('not allowed');
}

async function refreshPasskeyList(signal?: AbortSignal) {
  const list = document.getElementById('passkeys-list');
  if (!list) return;

  try {
    const html = await fetchPartial('/settings/security', { signal, redirect: 'error' });
    if (signal?.aborted) return;
    replaceWithSanitizedHtml(list, html);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!isCancellationError(msg)) {
      addToast('Failed to load passkeys. Please refresh the page.', 'error');
    }
  }
}

function attachDeleteListeners(container: Element, signal: AbortSignal) {
  const modal = document.getElementById('delete-passkey-modal') as HTMLDialogElement | null;
  const confirmBtn = document.querySelector<HTMLButtonElement>('[data-confirm-delete-passkey]');
  const nameSlot = modal?.querySelector<HTMLElement>('[data-delete-passkey-name]');

  container.addEventListener(
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>(
        '[data-action="delete-passkey"]'
      );
      const id = button?.dataset.passkeyId;
      if (!id || !modal || !confirmBtn) return;

      deleteController?.abort();
      deleteController = new AbortController();
      const opening = deleteController.signal;
      setButtonLoading(confirmBtn, false);
      if (nameSlot) nameSlot.textContent = button.dataset.passkeyName ?? '';
      modal.showModal();

      confirmBtn.addEventListener(
        'click',
        async () => {
          setButtonLoading(confirmBtn, true);
          try {
            const result = await authClient.passkey.deletePasskey({ id });
            if (result.error) {
              addToast(result.error.message || 'Failed to remove passkey', 'error');
              return;
            }
            await logSecurityActivity({ type: 'passkey_deleted', entityId: id });
            addToast('Passkey removed', 'success');
            await refreshPasskeyList(signal);
          } catch {
            addToast('Failed to remove passkey. Please try again.', 'error');
          } finally {
            if (!opening.aborted) {
              setButtonLoading(confirmBtn, false);
              modal.close();
            }
          }
        },
        { signal: opening }
      );
    },
    { signal }
  );
}

function initSecurityPasskeys() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const addBtn = document.getElementById('add-passkey-btn');
  if (!addBtn) return;

  addBtn.addEventListener(
    'click',
    async () => {
      (addBtn as HTMLButtonElement).disabled = true;
      try {
        const result = await authClient.passkey.addPasskey();
        if (result?.error) {
          const msg = result.error.message || '';
          if (isCancellationError(msg)) {
            addToast('No passkey was added', 'info');
          } else {
            addToast(msg || 'Could not add the passkey. Try again.', 'error');
          }
          return;
        }
        addToast('Passkey added', 'success');
        await refreshPasskeyList(signal);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (isCancellationError(msg)) {
          addToast('No passkey was added', 'info');
        } else {
          addToast('No passkey was added. Check your connection, or try another device.', 'error');
        }
      } finally {
        (addBtn as HTMLButtonElement).disabled = false;
      }
    },
    { signal }
  );

  const list = document.getElementById('passkeys-list');
  if (list) {
    attachDeleteListeners(list, signal);
    attachPasskeyRename(list, () => refreshPasskeyList(signal), signal);
  }
}

initSecurityPasskeys();

document.addEventListener('astro:page-load', initSecurityPasskeys);
document.addEventListener('astro:before-swap', () => {
  controller?.abort();
  deleteController?.abort();
});
