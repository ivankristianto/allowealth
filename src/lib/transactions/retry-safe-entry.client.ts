import { nanoid } from 'nanoid';
import { addToast } from '@/lib/stores/toastStore';
import type { TransactionOutput } from '@/lib/types/transaction';
import { editPayloadOf } from '@/lib/utils/transaction-row';

export const NETWORK_ERROR = 'Network error. Please try again.';
export const LATE_NETWORK_ERROR = 'Network error. Check whether your last entry was saved.';

export interface EntryRefusal {
  message: string;
  savedId?: string;
}

interface ApiError {
  code?: string;
  message?: string;
  details?: { transaction_id?: string };
}

export function entryIdOf(form: HTMLFormElement): string {
  form.dataset.entryId = form.dataset.entryId ?? nanoid();
  return form.dataset.entryId;
}

export function forgetEntryId(form: HTMLFormElement): void {
  delete form.dataset.entryId;
}

export function readRefusal(
  form: HTMLFormElement,
  error: ApiError | undefined,
  fallback: string
): EntryRefusal {
  const message = error?.message || fallback;
  if (error?.code !== 'DUPLICATE_TRANSACTION') return { message };
  const savedId = error.details?.transaction_id;
  if (savedId) return { message, savedId };
  forgetEntryId(form);
  return { message: `${message} Save again to add it as a new entry.` };
}

async function openSavedEntry(
  form: HTMLFormElement,
  savedId: string,
  beforeOpen: () => void
): Promise<void> {
  const entryId = form.dataset.entryId;
  try {
    const response = await fetch(`/api/transactions/${savedId}`);
    const result = await response.json();
    if (form.dataset.entryId !== entryId) return;
    if (!response.ok || !result.success) {
      throw new Error(result.error?.message || 'Failed to load the saved entry');
    }
    const saved: TransactionOutput = result.data;
    beforeOpen();
    document.dispatchEvent(
      new CustomEvent(
        saved.type === 'transfer' ? 'edit-transfer-drawer' : 'edit-transaction-drawer',
        {
          detail: editPayloadOf(saved),
        }
      )
    );
  } catch (error) {
    addToast(error instanceof Error ? error.message : 'Failed to load the saved entry', 'error');
  }
}

export function showEntryError(
  form: HTMLFormElement,
  target: HTMLElement | null,
  { message, savedId }: EntryRefusal,
  beforeOpen: () => void = () => {}
): void {
  if (!target) return;
  target.textContent = message;
  if (savedId) {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'link min-h-11 font-semibold';
    open.textContent = 'Open saved entry';
    open.addEventListener('click', () => void openSavedEntry(form, savedId, beforeOpen));
    target.append(open);
  }
  target.hidden = false;
  target.classList.remove('hidden');
  target.scrollIntoView({ block: 'center' });
}
