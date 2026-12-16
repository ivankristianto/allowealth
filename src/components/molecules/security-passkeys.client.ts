/**
 * Security Passkeys Client Script
 *
 * Handles passkey management (list, add, delete) on the Security settings page.
 * Uses Better Auth passkey client methods.
 */

import { authClient } from '@/lib/auth/client';
import { logSecurityActivity } from '@/lib/security-activity.client';
import { addToast } from '@/lib/stores/toastStore';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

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
    const html = await fetchPartial('/settings/security', { signal });
    if (signal?.aborted) return;
    replaceWithSanitizedHtml(list, html);
    if (signal) attachDeleteListeners(list, signal);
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

  container.querySelectorAll<HTMLButtonElement>('[data-action="delete-passkey"]').forEach((btn) => {
    btn.addEventListener(
      'click',
      () => {
        const id = btn.dataset.passkeyId;
        if (!id || !modal || !confirmBtn) return;

        // Abort previous delete controller to avoid duplicate listeners
        deleteController?.abort();
        deleteController = new AbortController();

        confirmBtn.dataset.deletingPasskeyId = id;
        modal.showModal();

        // Attach confirmation listener with its own AbortController
        confirmBtn.addEventListener(
          'click',
          async () => {
            const passkeyId = confirmBtn.dataset.deletingPasskeyId;
            if (!passkeyId) return;

            modal.close();
            confirmBtn.disabled = true;

            try {
              const result = await authClient.passkey.deletePasskey({ id: passkeyId });
              if (result.error) {
                addToast(result.error.message || 'Failed to remove passkey', 'error');
                confirmBtn.disabled = false;
                return;
              }
              await logSecurityActivity({ type: 'passkey_deleted', entityId: passkeyId });
              addToast('Passkey removed', 'success');
              await refreshPasskeyList(signal);
            } catch {
              addToast('Failed to remove passkey. Please try again.', 'error');
              confirmBtn.disabled = false;
            }
          },
          { once: true, signal: deleteController.signal }
        );
      },
      { signal }
    );
  });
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
            addToast('Registration cancelled', 'info');
          } else {
            addToast(msg || 'Failed to register passkey', 'error');
          }
          return;
        }
        const createdPasskeyId =
          result && typeof result === 'object' && 'data' in result && result.data?.id
            ? String(result.data.id)
            : undefined;
        await logSecurityActivity({ type: 'passkey_created', entityId: createdPasskeyId });
        addToast('Passkey registered successfully', 'success');
        await refreshPasskeyList(signal);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (isCancellationError(msg)) {
          addToast('Registration cancelled', 'info');
        } else {
          addToast("This device doesn't support passkeys or registration was cancelled", 'error');
        }
      } finally {
        (addBtn as HTMLButtonElement).disabled = false;
      }
    },
    { signal }
  );

  // Attach delete listeners to server-rendered passkey items
  const list = document.getElementById('passkeys-list');
  if (list) {
    attachDeleteListeners(list, signal);
  }
}

initSecurityPasskeys();

document.addEventListener('astro:page-load', initSecurityPasskeys);
document.addEventListener('astro:before-swap', () => {
  controller?.abort();
  deleteController?.abort();
});
