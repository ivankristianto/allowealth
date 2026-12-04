/**
 * /accounts/categories: tab filtering, the create, edit and delete dialogs, and the island
 * group that reloads the count and table after a search or a saved change.
 */

import { addToast } from '@/lib/stores/toastStore';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import { ACCOUNT_CATEGORIES_CHANGED } from '@/lib/accounts/category-events';

type RegionName = 'count' | 'table';

const islands = createIslandGroup<RegionName>({
  endpoint: '/api/account-categories',
  regions: { count: {}, table: {} },
  // Category rows carry no amounts, so the currency the group sends is ignored
  currency: () => 'IDR',
});

// Store current filter state
let currentTypeFilter: 'account' | 'liability' = 'account';

// Prevent duplicate listener attachment
let listenersAttached = false;
let controller: AbortController | null = null;

/**
 * Get current type filter from URL or default
 */
function getTypeFilter(): 'account' | 'liability' {
  const url = new URL(window.location.href);
  const type = url.searchParams.get('type');
  return type === 'account' || type === 'liability' ? type : 'account';
}

/**
 * Open the category modal for create or edit.
 * Queries DOM elements fresh each time to avoid stale references.
 */
function openCategoryModal(
  mode: 'create' | 'edit',
  values?: { id?: string; name?: string; description?: string; type?: 'account' | 'liability' }
): void {
  const categoryModal = document.getElementById(
    'account-category-modal'
  ) as HTMLDialogElement | null;
  const modalContainer = document.querySelector('[data-account-category-modal-container]');

  if (!categoryModal || !modalContainer) return;

  const categoryForm = modalContainer.querySelector(
    '[data-account-category-form]'
  ) as HTMLFormElement | null;
  if (!categoryForm) return;

  const modalTitle = modalContainer.querySelector('[data-modal-title]');
  const modalSubtitle = modalContainer.querySelector('[data-modal-subtitle]');
  const modalSubmitText = modalContainer.querySelector('[data-submit-text]');
  const modalErrorDiv = modalContainer.querySelector('[data-form-error]') as HTMLElement | null;

  if (modalTitle) {
    modalTitle.textContent = mode === 'edit' ? 'Edit Category' : 'Add Category';
  }
  if (modalSubtitle) {
    modalSubtitle.textContent =
      mode === 'edit'
        ? 'Update the category details.'
        : 'Create a new category for your accounts or liabilities.';
  }
  if (modalSubmitText) {
    modalSubmitText.textContent = mode === 'edit' ? 'Update Category' : 'Save Category';
  }

  const idInput = categoryForm.querySelector('[name="id"]') as HTMLInputElement | null;
  const nameInput = categoryForm.querySelector('[name="name"]') as HTMLInputElement | null;
  const descriptionInput = categoryForm.querySelector(
    '[name="description"]'
  ) as HTMLTextAreaElement | null;
  const typeSelect = categoryForm.querySelector('[name="type"]') as HTMLSelectElement | null;

  if (mode === 'create') {
    categoryForm.reset();
    if (idInput) idInput.value = '';
    if (typeSelect) typeSelect.value = currentTypeFilter;
  } else {
    if (idInput) idInput.value = values?.id || '';
    if (nameInput) nameInput.value = values?.name || '';
    if (descriptionInput) descriptionInput.value = values?.description || '';
    if (typeSelect) typeSelect.value = values?.type || 'account';
  }

  modalContainer.setAttribute('data-mode', mode);
  modalErrorDiv?.classList.add('hidden');
  if (modalErrorDiv) modalErrorDiv.textContent = '';

  categoryModal.showModal();
}

/**
 * Open the delete confirmation dialog.
 * Queries DOM elements fresh each time to avoid stale references.
 */
function openDeleteDialog(categoryId: string, categoryName: string, categoryMeta: string): void {
  const deleteDialog = document.getElementById(
    'account-category-delete-dialog'
  ) as HTMLDialogElement | null;
  const deleteContainer = document.querySelector('[data-account-category-delete-dialog-container]');

  if (!deleteDialog || !deleteContainer) return;

  deleteContainer.setAttribute('data-category-id', categoryId);

  const deleteCategoryName = deleteContainer.querySelector('[data-category-name]');
  const deleteCategoryMeta = deleteContainer.querySelector('[data-category-meta]');
  const deleteErrorDiv = deleteContainer.querySelector(
    '[data-confirm-error]'
  ) as HTMLElement | null;

  if (deleteCategoryName) deleteCategoryName.textContent = categoryName;
  if (deleteCategoryMeta) deleteCategoryMeta.textContent = categoryMeta;
  deleteErrorDiv?.classList.add('hidden');
  if (deleteErrorDiv) deleteErrorDiv.textContent = '';

  deleteDialog.showModal();
}

async function refreshTable(regions?: RegionName[]): Promise<void> {
  // The page script stays loaded after a soft navigation to a page without the table
  if (!islands.region('table')) return;
  const params = new URLSearchParams({ type: currentTypeFilter });
  const search = new URL(window.location.href).searchParams.get('search');
  if (search) params.set('search', search);
  try {
    await islands.refresh(params, regions ? { regions, partial: 'table' } : {});
  } catch {
    addToast('Could not reload the categories. Refresh the page to see your changes.', 'error');
  }
}

/**
 * Initialize the categories page
 */
function initAccountCategoriesPage(): void {
  // Always update filter state from URL
  currentTypeFilter = getTypeFilter();

  // All listeners guarded — prevents duplication on astro:page-load re-init
  if (listenersAttached) return;
  listenersAttached = true;
  controller = new AbortController();
  const { signal } = controller;

  const searchForm = document.getElementById(
    'account-category-search-form'
  ) as HTMLFormElement | null;

  searchForm?.addEventListener(
    'submit',
    (event: SubmitEvent) => {
      event.preventDefault();
      const search = ((new FormData(searchForm).get('search') as string | null) ?? '').trim();
      const url = new URL(window.location.href);
      if (search) url.searchParams.set('search', search);
      else url.searchParams.delete('search');
      url.searchParams.set('type', currentTypeFilter);
      window.history.replaceState({}, '', url.toString());
      void refreshTable(['table']);
    },
    { signal }
  );

  document.addEventListener(ACCOUNT_CATEGORIES_CHANGED, () => void refreshTable(), { signal });

  // Client-side tab filtering — show/hide rows by type without server round-trip
  document.addEventListener(
    'tab-toggle-change',
    ((e: CustomEvent<{ name: string; value: string }>) => {
      if (e.detail.name !== 'type') return;
      const activeType = e.detail.value as 'account' | 'liability';
      currentTypeFilter = activeType;

      // Show/hide rows (scoped to tr elements to avoid toggling edit buttons)
      document.querySelectorAll<HTMLElement>('tr[data-category-type]').forEach((row) => {
        row.classList.toggle('hidden', row.dataset.categoryType !== activeType);
      });

      // Update the hidden type input in the search form
      const hiddenTypeInput = document.querySelector<HTMLInputElement>(
        '#account-category-search-form input[name="type"]'
      );
      if (hiddenTypeInput) hiddenTypeInput.value = activeType;
    }) as EventListener,
    { signal }
  );

  // Create category button
  document.querySelectorAll('[data-action="create-account-category"]').forEach((btn) => {
    btn.addEventListener(
      'click',
      (e: Event) => {
        e.preventDefault();
        openCategoryModal('create');
      },
      { signal }
    );
  });

  // Edit & delete — event delegation on document
  // (needed because AJAX injection replaces table rows)

  // Edit category
  document.addEventListener(
    'click',
    (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const target = event.target.closest(
        '[data-action="edit-account-category"]'
      ) as HTMLElement | null;
      if (!target) return;
      if ((target as HTMLButtonElement).disabled) return;

      const categoryId = target.dataset.categoryId || '';
      if (!categoryId) return;

      openCategoryModal('edit', {
        id: categoryId,
        name: target.dataset.categoryName || '',
        description: target.dataset.categoryDescription || '',
        type: (target.dataset.categoryType as 'account' | 'liability') || 'account',
      });
    },
    { signal }
  );

  // Delete category
  document.addEventListener(
    'click',
    (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const target = event.target.closest(
        '[data-action="delete-account-category"]'
      ) as HTMLElement | null;
      if (!target) return;
      if ((target as HTMLButtonElement).disabled) return;

      const categoryId = target.dataset.categoryId || '';
      const categoryName = target.dataset.categoryName || '';
      const categoryMeta = target.dataset.categoryMeta || '';

      if (categoryId) {
        openDeleteDialog(categoryId, categoryName, categoryMeta);
      }
    },
    { signal }
  );
}

function cleanupAccountCategoriesPage(): void {
  islands.abort();
  controller?.abort();
  controller = null;
  listenersAttached = false;
}

// Initialize on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAccountCategoriesPage);
} else {
  initAccountCategoriesPage();
}

// Re-initialize on Astro page navigation (updates filter state from URL)
document.addEventListener('astro:page-load', initAccountCategoriesPage);
document.addEventListener('astro:before-swap', cleanupAccountCategoriesPage);
