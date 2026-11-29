import { FILTERS_RESET_EVENT } from '@/lib/constants/events';

const valueOf = (id: string): string =>
  (document.getElementById(id) as HTMLInputElement | null)?.value.trim() ?? '';

/** How many of the sheet's filters (search, categories, accounts, member) are on. */
export function countActiveSheetFilters(values: {
  search: string;
  categories: string;
  accounts: string;
  member: string;
}): number {
  return [values.search, values.categories, values.accounts, values.member].filter(
    (value) => value !== ''
  ).length;
}

/**
 * Phone filter sheet for /transactions. The desktop controls stay the source of truth:
 * the sheet's search forwards to #search-input, and its category and account lists are
 * MultiSelectDropdown mirrors that sync through filterChange events.
 */
export function initTransactionFilterSheet(signal: AbortSignal): void {
  const sheet = document.querySelector<HTMLDialogElement>('[data-filter-sheet]');
  const openButton = document.querySelector<HTMLButtonElement>('[data-filter-sheet-open]');
  const sheetSearch = sheet?.querySelector<HTMLInputElement>('[data-sheet-search]');
  const badge = document.querySelector<HTMLElement>('[data-filter-count]');
  if (!sheet || !openButton) return;

  const updateBadge = () => {
    if (!badge) return;
    const count = countActiveSheetFilters({
      search: valueOf('search-input'),
      categories: valueOf('category-filter'),
      accounts: valueOf('account-filter'),
      member: valueOf('member-filter'),
    });
    badge.classList.toggle('hidden', count === 0);
    const number = badge.querySelector('[aria-hidden="true"]');
    if (number) number.textContent = String(count);
  };

  openButton.addEventListener(
    'click',
    () => {
      if (sheetSearch) sheetSearch.value = valueOf('search-input');
      sheet.showModal();
    },
    { signal }
  );

  sheetSearch?.addEventListener(
    'input',
    () => {
      const mainSearch = document.getElementById('search-input') as HTMLInputElement | null;
      if (!mainSearch) return;
      mainSearch.value = sheetSearch.value;
      mainSearch.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { signal }
  );

  // Enter in the search field shows the results.
  sheetSearch?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        sheet.close();
      }
    },
    { signal }
  );

  document.getElementById('search-input')?.addEventListener('input', updateBadge, { signal });
  window.addEventListener('filterChange', updateBadge, { signal });
  window.addEventListener(
    FILTERS_RESET_EVENT,
    () => {
      if (sheetSearch) sheetSearch.value = '';
      const memberLabel = sheet.querySelector('[data-sheet-member-label]');
      if (memberLabel) memberLabel.textContent = 'All';
      // The reset handlers that clear the hidden inputs run in the same dispatch.
      queueMicrotask(updateBadge);
    },
    { signal }
  );
  window.addEventListener('popstate', () => queueMicrotask(updateBadge), { signal });
  document.addEventListener('astro:before-swap', () => sheet.close(), { signal });
}
