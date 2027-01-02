import { swipeDeletesSettled } from '@/components/organisms/TransactionSwipeDelete.client';
import { transactionFiltersStore } from '@/lib/stores/transactionFiltersStore';
import { transactionsDataStore } from '@/lib/stores/transactionsDataStore';
import { addToast, removeToast } from '@/lib/stores/toastStore';
import { writeTransactionListParams } from '@/lib/utils/transaction-filter-chips';

let isExporting = false;

async function saveFile(response: Response): Promise<void> {
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download =
    response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
    'transactions.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportTransactions(): Promise<void> {
  if (isExporting) return;
  isExporting = true;
  const working = addToast('Exporting transactions...', 'info', { duration: 0 });
  const params = new URLSearchParams();
  writeTransactionListParams(params, { ...transactionFiltersStore.get(), page: 1 });
  params.set('currency', transactionsDataStore.get().currency);

  let message = 'Could not export. Check your connection and try again.';
  let type: 'success' | 'info' | 'error' = 'error';
  try {
    await swipeDeletesSettled();
    const response = await fetch(`/api/transactions/export?${params}`);
    const count = Number(response.headers.get('X-Transaction-Count'));
    if (!response.ok) {
      const { error } = await response.json();
      message = `Could not export. ${error.message}`;
    } else if (count === 0) {
      message = 'No transactions match your filters, so there is nothing to export.';
      type = 'info';
    } else {
      await saveFile(response);
      message = `Exported ${count} transaction${count === 1 ? '' : 's'}`;
      type = 'success';
    }
  } catch (error) {
    console.error('Export failed:', error);
  } finally {
    isExporting = false;
    removeToast(working);
    addToast(message, type);
  }
}

/** Import and export from the /transactions header menu, delegated so any trigger works. */
export function initTransactionActions(signal: AbortSignal): void {
  document.addEventListener(
    'click',
    async (event) => {
      if (!(event.target instanceof Element)) return;
      const target = event.target;

      if (target.closest('[data-import-csv-button]')) {
        const { navigate } = await import('astro:transitions/client');
        await navigate('/transactions/import');
      } else if (target.closest('[data-export-csv-button]')) {
        await exportTransactions();
      }
    },
    { signal }
  );
}
