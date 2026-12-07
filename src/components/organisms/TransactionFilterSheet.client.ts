import { FILTERS_RESET_EVENT } from '@/lib/constants/events';
import { LG_MEDIA_QUERY } from '@/lib/constants/breakpoints';
import { computePosition } from '@/lib/ui/popover.client';

const PANEL_GAP = 8;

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

/** Shows `userId` as the chosen member in the Filters dialog ('' is everyone). */
export function setMemberFilterUI(userId: string): void {
  const input = document.getElementById('member-filter') as HTMLInputElement | null;
  if (input) input.value = userId;
  let name = 'All';
  document.querySelectorAll<HTMLElement>('[data-member-option]').forEach((option) => {
    const chosen = option.dataset.memberOption === userId;
    option.setAttribute('aria-pressed', String(chosen));
    if (chosen) name = option.dataset.memberName || name;
  });
  const label = document.querySelector('[data-member-label]');
  if (label) label.textContent = name;
}

function setBadge(badge: HTMLElement | null, count: number): void {
  if (!badge) return;
  // The attribute, not the class: the badges carry breakpoint display classes
  badge.hidden = count === 0;
  const number = badge.querySelector('[aria-hidden="true"]');
  if (number) number.textContent = String(count);
}

/** Refreshes the Filters button's counts from the dialog's inputs and the toolbar search. */
export function updateFilterBadges(): void {
  const values = {
    search: valueOf('search-input'),
    categories: valueOf('category-filter'),
    accounts: valueOf('account-filter'),
    member: valueOf('member-filter'),
  };
  setBadge(document.querySelector('[data-filter-count="sheet"]'), countActiveSheetFilters(values));
  setBadge(
    document.querySelector('[data-filter-count="panel"]'),
    countActiveSheetFilters({ ...values, search: '' })
  );
}

/** From lg the dialog drops under its button like a menu; below lg it stays a bottom sheet. */
function placeUnder(dialog: HTMLDialogElement, trigger: HTMLElement): void {
  if (!window.matchMedia(LG_MEDIA_QUERY).matches) {
    dialog.style.removeProperty('inset');
    dialog.style.removeProperty('max-height');
    return;
  }
  const box = trigger.getBoundingClientRect();
  const top = box.bottom + PANEL_GAP;
  dialog.style.maxHeight = `${window.innerHeight - top - PANEL_GAP}px`;
  const { left } = computePosition(
    box,
    { width: dialog.offsetWidth, height: 0 },
    { width: document.documentElement.clientWidth, height: window.innerHeight },
    'bottom-end'
  );
  dialog.style.inset = `${Math.round(top)}px auto auto ${left}px`;
}

/**
 * The Filters dialog for /transactions. Its category and account lists are the page's only
 * filter controls; the sheet's search forwards to the toolbar's #search-input.
 */
export function initTransactionFilterSheet(signal: AbortSignal): void {
  const sheet = document.querySelector<HTMLDialogElement>('[data-filter-sheet]');
  const openButton = document.querySelector<HTMLButtonElement>('[data-filter-sheet-open]');
  const sheetSearch = sheet?.querySelector<HTMLInputElement>('[data-sheet-search]');
  if (!sheet || !openButton) return;

  openButton.addEventListener(
    'click',
    () => {
      if (sheetSearch) sheetSearch.value = valueOf('search-input');
      const wide = window.matchMedia(LG_MEDIA_QUERY).matches;
      // The panel shows every group at once; the sheet keeps them folded
      sheet.querySelectorAll('details').forEach((section) => (section.open = wide));
      sheet.showModal();
      placeUnder(sheet, openButton);
    },
    { signal }
  );

  sheet.addEventListener(
    'click',
    (event) => {
      const option = (event.target as Element).closest<HTMLElement>('[data-member-option]');
      if (!option) return;
      const userId = option.dataset.memberOption ?? '';
      setMemberFilterUI(userId);
      window.dispatchEvent(
        new CustomEvent('filterChange', { detail: { type: 'user_id', value: userId } })
      );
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

  document
    .getElementById('search-input')
    ?.addEventListener('input', updateFilterBadges, { signal });
  window.addEventListener('filterChange', () => queueMicrotask(updateFilterBadges), { signal });
  window.addEventListener(
    FILTERS_RESET_EVENT,
    () => {
      if (sheetSearch) sheetSearch.value = '';
      setMemberFilterUI('');
      // The reset handlers that clear the hidden inputs run in the same dispatch.
      queueMicrotask(updateFilterBadges);
    },
    { signal }
  );
  window.addEventListener('popstate', () => queueMicrotask(updateFilterBadges), { signal });
  document.addEventListener('astro:before-swap', () => sheet.close(), { signal });
}
