import { onPageReady } from '@/lib/page-lifecycle.client';
import { setButtonLoading } from '@/lib/client-utils';
import { addToast } from '@/lib/stores/toastStore';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { navigate } from 'astro:transitions/client';

onPageReady((signal) => {
  const statusBtn = document.querySelector('[data-status-btn]') as HTMLButtonElement | null;
  if (statusBtn) {
    statusBtn.disabled = false;
    statusBtn.addEventListener(
      'click',
      async () => {
        const workspaceId = statusBtn.dataset.workspaceId;
        const action = statusBtn.dataset.statusBtn === 'reactivate' ? 'reactivate' : 'archive';
        const pastTense = action === 'reactivate' ? 'reactivated' : 'archived';
        if (!workspaceId) return;

        setButtonLoading(statusBtn, true);
        try {
          const response = await fetch(`/api/admin/workspaces/${workspaceId}/${action}`, {
            method: 'POST',
            credentials: 'include',
            headers: getCsrfHeaders(),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.error?.message || `Failed to ${action} workspace`);
          }
          if (signal.aborted || !statusBtn.isConnected) return;
          addToast(`Workspace ${pastTense} successfully`, 'success');
          window.location.reload();
        } catch (err) {
          if (signal.aborted || !statusBtn.isConnected) return;
          const message = err instanceof Error ? err.message : `Failed to ${action} workspace`;
          addToast(message, 'error');
          setButtonLoading(statusBtn, false);
        }
      },
      { signal }
    );
  }

  // Delete button and modal handlers
  const deleteBtn = document.querySelector('[data-delete-btn]') as HTMLButtonElement | null;
  const deleteModal = document.getElementById('delete-workspace-modal') as HTMLDialogElement | null;
  const confirmInput = deleteModal?.querySelector(
    '[data-confirm-name-input]'
  ) as HTMLInputElement | null;
  const confirmDeleteBtn = deleteModal?.querySelector(
    '[data-confirm-delete]'
  ) as HTMLButtonElement | null;

  if (deleteBtn && deleteModal && confirmInput && confirmDeleteBtn) {
    deleteBtn.disabled = false;
    const workspaceName = deleteBtn.dataset.workspaceName || '';
    const workspaceId = deleteBtn.dataset.workspaceId || '';

    deleteBtn.addEventListener(
      'click',
      () => {
        confirmInput.value = '';
        confirmDeleteBtn.disabled = true;
        deleteModal.showModal();
      },
      { signal }
    );

    confirmInput.addEventListener(
      'input',
      () => {
        confirmDeleteBtn.disabled = confirmInput.value !== workspaceName;
      },
      { signal }
    );

    confirmDeleteBtn.addEventListener(
      'click',
      async () => {
        setButtonLoading(confirmDeleteBtn, true);
        try {
          const response = await fetch(`/api/admin/workspaces/${workspaceId}/delete`, {
            method: 'DELETE',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...getCsrfHeaders(),
            },
            body: JSON.stringify({ confirmName: confirmInput.value }),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.error?.message || 'Failed to delete workspace');
          }
          if (signal.aborted || !deleteBtn.isConnected) return;
          addToast('Workspace deleted successfully', 'success');
          navigate('/admin/workspaces');
        } catch (err) {
          if (signal.aborted || !deleteBtn.isConnected) return;
          const message = err instanceof Error ? err.message : 'Failed to delete workspace';
          addToast(message, 'error');
          deleteModal.close();
          setButtonLoading(confirmDeleteBtn, false);
          confirmDeleteBtn.disabled = confirmInput.value !== workspaceName;
        }
      },
      { signal }
    );
  }
});
