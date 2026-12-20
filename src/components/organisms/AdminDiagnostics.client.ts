import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { spinnerClass } from '@/lib/ui/spinner';

async function refreshDiagnostics(refreshButton: HTMLButtonElement, signal: AbortSignal) {
  const hadFocus = document.activeElement === refreshButton;
  refreshButton.disabled = true;
  const originalText = refreshButton.innerHTML;
  refreshButton.innerHTML = `
    <span class="${spinnerClass('sm')}"></span>
    Refreshing...
  `;

  try {
    const response = await fetch('/api/admin/diagnostics', {
      method: 'GET',
      signal,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to refresh diagnostics: ${response.statusText}`);
    }

    // On success, reload the page to show updated data
    if (refreshButton.isConnected) window.location.reload();
  } catch (err) {
    // On error, show toast notification
    const errorMessage = err instanceof Error ? err.message : 'Failed to refresh diagnostics';
    if (signal.aborted || !refreshButton.isConnected) return;
    addToast(errorMessage, 'error');

    // Restore button state
    refreshButton.disabled = false;
    refreshButton.innerHTML = originalText;
    if (hadFocus && document.activeElement === document.body) {
      refreshButton.focus({ preventScroll: true });
    }
  }
}

onPageReady((signal) => {
  const refreshButton = document.querySelector<HTMLButtonElement>('#refresh-diagnostics');
  if (!refreshButton) return;
  refreshButton.addEventListener('click', () => refreshDiagnostics(refreshButton, signal), {
    signal,
  });
  refreshButton.disabled = false;
});
