export const ACCOUNTS_CHANGED = 'accounts:changed';

export function announceAccountsChanged(): void {
  if (document.getElementById('accounts-page')) {
    document.dispatchEvent(new CustomEvent(ACCOUNTS_CHANGED));
    return;
  }
  window.location.reload();
}
