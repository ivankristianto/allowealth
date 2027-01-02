/**
 * Transaction Selection Store
 *
 * Manages selected transaction IDs for bulk operations.
 * Selection is page-scoped and should be cleared on filter/pagination/navigation changes.
 */

import { atom, computed } from 'nanostores';

export const selectedTransactionIds = atom<Set<string>>(new Set());

export const selectedCount = computed(selectedTransactionIds, (ids) => ids.size);

export const hasSelection = computed(selectedTransactionIds, (ids) => ids.size > 0);

export function toggleSelection(id: string): void {
  const current = new Set(selectedTransactionIds.get());
  if (current.has(id)) {
    current.delete(id);
  } else {
    current.add(id);
  }
  selectedTransactionIds.set(current);
}

export function selectAll(ids: string[]): void {
  selectedTransactionIds.set(new Set(ids));
}

export function clearSelection(): void {
  selectedTransactionIds.set(new Set());
}

export function isSelected(id: string): boolean {
  return selectedTransactionIds.get().has(id);
}

export function getSelectedIds(): string[] {
  return Array.from(selectedTransactionIds.get());
}
