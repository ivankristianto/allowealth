/**
 * AccountSearch Client Script
 *
 * Debounced client-side search that filters account rows by name. Hides non-matching
 * [data-account-row] elements, hides a group whose rows are all hidden, and shows a
 * "no results" message when nothing matches.
 */

const DEBOUNCE_MS = 150;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let controller: AbortController | null = null;

function filterAccounts(query: string): void {
  const normalizedQuery = query.trim().toLowerCase();
  let visibleCount = 0;

  document.querySelectorAll<HTMLElement>('[data-account-group]').forEach((group) => {
    let groupVisible = 0;
    group.querySelectorAll<HTMLElement>('[data-account-row]').forEach((row) => {
      const name = (row.getAttribute('data-account-name') || '').toLowerCase();
      const matches = !normalizedQuery || name.includes(normalizedQuery);
      row.classList.toggle('hidden', !matches);
      if (matches) groupVisible++;
    });
    group.classList.toggle('hidden', groupVisible === 0);
    visibleCount += groupVisible;
  });

  const noResultsEl = document.querySelector<HTMLElement>('[data-account-search-no-results]');
  if (noResultsEl) {
    noResultsEl.classList.toggle('hidden', !(visibleCount === 0 && normalizedQuery));
  }
}

function initAccountSearch(): void {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const input = document.querySelector<HTMLInputElement>('[data-account-search]');
  if (!input) return;

  input.addEventListener(
    'input',
    () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        filterAccounts(input.value);
      }, DEBOUNCE_MS);
    },
    { signal }
  );

  // Support clearing via Escape key
  input.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && input.value) {
        e.preventDefault();
        input.value = '';
        filterAccounts('');
      }
    },
    { signal }
  );
}

function cleanupAccountSearch(): void {
  controller?.abort();
  controller = null;

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = null;
}

/** Runs the current search again, e.g. after the list region was swapped by a reload. */
function reapplyAccountSearch(): void {
  const input = document.querySelector<HTMLInputElement>('[data-account-search]');
  if (input?.value) filterAccounts(input.value);
}

export { initAccountSearch, reapplyAccountSearch };
document.addEventListener('astro:page-load', initAccountSearch);
document.addEventListener('astro:before-swap', cleanupAccountSearch);
