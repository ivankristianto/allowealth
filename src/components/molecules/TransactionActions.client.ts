import { addToast } from '@/lib/stores/toastStore';
import { getWorkspaceToday } from '@/lib/utils/workspace-time.client';

async function exportTransactions(): Promise<void> {
  try {
    // The export follows the filters in the current URL.
    const params = new URLSearchParams(window.location.search);
    const response = await fetch(`/api/transactions/export?${params.toString()}`);
    if (!response.ok) {
      throw new Error('Failed to export transactions');
    }

    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `transactions-${getWorkspaceToday()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(downloadUrl);

    addToast('Transactions exported successfully!', 'success');
  } catch (err) {
    console.error('Export failed:', err);
    addToast('Failed to export transactions. Please try again.', 'error');
  }
}

/**
 * Import, export and scan for /transactions. Delegated, so the action bar (from lg) and the
 * header overflow menu (below lg) share one handler.
 */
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
      } else if (target.closest('[data-action-id="scan-receipt"]')) {
        addToast('Receipt scanning coming soon!', 'info');
      }
    },
    { signal }
  );
}
