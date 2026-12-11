/**
 * The accounts page menu and empty-state buttons: one delegated listener, so it keeps working
 * when the page's regions are swapped by a reload.
 */

import { onPageReady } from '@/lib/page-lifecycle.client';

/** Asks the account form to open for a new account, in the given default category. */
export function openNewAccountForm(defaultCategoryId: string): void {
  document.dispatchEvent(
    new CustomEvent('open-account-form', {
      detail: { name: '', categoryId: defaultCategoryId, balance: '' },
    })
  );
}

function onClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const addButton = target?.closest<HTMLButtonElement>('[data-add-account-btn]');
  if (addButton && !addButton.disabled) {
    openNewAccountForm(addButton.dataset.defaultCategoryId || '');
    return;
  }
  const dialogButton = target?.closest<HTMLButtonElement>('[data-open-dialog]');
  if (!dialogButton || dialogButton.disabled) return;
  const dialog = document.getElementById(dialogButton.dataset.openDialog || '');
  if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
}

export function initAccountPageActions(): void {
  onPageReady((signal) => {
    document.addEventListener('click', onClick, { signal });
  });
}
