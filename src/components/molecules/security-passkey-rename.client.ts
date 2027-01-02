import { authClient } from '@/lib/auth/client';
import { setButtonLoading } from '@/lib/client-utils';
import { clearFieldErrors, showFieldErrors } from '@/lib/forms/field-errors.client';
import { passkeyNameError } from '@/lib/passkey-name';
import { addToast } from '@/lib/stores/toastStore';

const SAVE_FAILED = 'Could not rename the passkey. Please try again.';

async function saveName(id: string, name: string): Promise<string | null> {
  try {
    const { error } = await authClient.passkey.updatePasskey({ id, name });
    return error ? error.message || SAVE_FAILED : null;
  } catch {
    return SAVE_FAILED;
  }
}

export function attachPasskeyRename(
  list: HTMLElement,
  refreshList: () => Promise<void>,
  signal: AbortSignal
): void {
  const modal = document.querySelector<HTMLDialogElement>('#rename-passkey-modal');
  const form = modal?.querySelector<HTMLFormElement>('[data-rename-passkey-form]');
  const input = form?.querySelector<HTMLInputElement>('input[name="name"]');
  const saveButton = form?.querySelector<HTMLButtonElement>('[data-submit-rename-passkey]');
  if (!modal || !form || !input || !saveButton) return;

  let passkeyId = '';
  let latestAttempt = 0;

  list.addEventListener(
    'click',
    (event) => {
      const opener = (event.target as Element | null)?.closest<HTMLButtonElement>(
        '[data-action="rename-passkey"]'
      );
      if (!opener?.dataset.passkeyId) return;

      latestAttempt += 1;
      passkeyId = opener.dataset.passkeyId;
      setButtonLoading(saveButton, false);
      clearFieldErrors(form);
      input.value = opener.dataset.passkeyName ?? '';
      opener.focus();
      modal.showModal();
      input.focus();
      input.select();
    },
    { signal }
  );

  form
    .querySelector('[data-cancel-rename-passkey]')
    ?.addEventListener('click', () => modal.close(), { signal });

  form.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();
      const id = passkeyId;
      const name = input.value.trim();
      const nameError = passkeyNameError(name);
      if (nameError) {
        showFieldErrors(form, { name: nameError });
        return;
      }

      const attempt = ++latestAttempt;
      clearFieldErrors(form);
      setButtonLoading(saveButton, true);
      const saveError = await saveName(id, name);
      const stillShown = attempt === latestAttempt && modal.open;
      if (attempt === latestAttempt) setButtonLoading(saveButton, false);

      if (saveError) {
        if (stillShown) showFieldErrors(form, { name: saveError });
        else addToast(saveError, 'error');
        return;
      }

      if (stillShown) modal.close();
      addToast('Passkey renamed', 'success');
      await refreshList();
      if (document.activeElement === document.body) {
        list
          .querySelector<HTMLElement>(
            `[data-action="rename-passkey"][data-passkey-id="${CSS.escape(id)}"]`
          )
          ?.focus();
      }
    },
    { signal }
  );
}
