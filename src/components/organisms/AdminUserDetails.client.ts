import { onPageReady } from '@/lib/page-lifecycle.client';
import { setButtonLoading } from '@/lib/client-utils';
import { addToast } from '@/lib/stores/toastStore';
import { getCsrfHeaders } from '@/lib/csrf-client';

onPageReady((signal) => {
  const page = document.querySelector('[data-testid="admin-user-details"]');
  if (!page) return;
  const deactivateBtn = page.querySelector('[data-deactivate-btn]') as HTMLButtonElement | null;
  const deactivateModal = document.getElementById(
    'deactivate-user-modal'
  ) as HTMLDialogElement | null;
  const confirmDeactivateBtn = deactivateModal?.querySelector(
    '[data-confirm-deactivate]'
  ) as HTMLButtonElement | null;

  if (deactivateBtn && deactivateModal && confirmDeactivateBtn) {
    const userId = deactivateBtn.dataset.userId || '';
    deactivateBtn.disabled = false;

    deactivateBtn.addEventListener(
      'click',
      () => {
        deactivateModal.showModal();
      },
      { signal }
    );

    confirmDeactivateBtn.addEventListener(
      'click',
      async () => {
        setButtonLoading(confirmDeactivateBtn, true);
        try {
          const response = await fetch(`/api/admin/users/${userId}/deactivate`, {
            method: 'POST',
            credentials: 'include',
            headers: getCsrfHeaders(),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.error?.message || 'Failed to deactivate user');
          }
          if (signal.aborted || !deactivateBtn.isConnected) return;
          addToast('User deactivated successfully', 'success');
          window.location.reload();
        } catch (err) {
          if (signal.aborted || !deactivateBtn.isConnected) return;
          const message = err instanceof Error ? err.message : 'Failed to deactivate user';
          addToast(message, 'error');
          deactivateModal.close();
          setButtonLoading(confirmDeactivateBtn, false);
        }
      },
      { signal }
    );
  }

  const reactivateBtn = page.querySelector('[data-reactivate-btn]') as HTMLButtonElement | null;
  if (reactivateBtn) {
    reactivateBtn.disabled = false;
    reactivateBtn.addEventListener(
      'click',
      async () => {
        const userId = reactivateBtn.dataset.userId;
        if (!userId) return;

        setButtonLoading(reactivateBtn, true);
        try {
          const response = await fetch(`/api/admin/users/${userId}/reactivate`, {
            method: 'POST',
            credentials: 'include',
            headers: getCsrfHeaders(),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.error?.message || 'Failed to reactivate user');
          }
          if (signal.aborted || !reactivateBtn.isConnected) return;
          addToast('User reactivated successfully', 'success');
          window.location.reload();
        } catch (err) {
          if (signal.aborted || !reactivateBtn.isConnected) return;
          const message = err instanceof Error ? err.message : 'Failed to reactivate user';
          addToast(message, 'error');
          setButtonLoading(reactivateBtn, false);
        }
      },
      { signal }
    );
  }

  const roleSelect = page.querySelector('[data-role-select]') as HTMLSelectElement | null;
  const saveRoleBtn = page.querySelector('[data-save-role-btn]') as HTMLButtonElement | null;

  if (roleSelect && saveRoleBtn) {
    const userId = roleSelect.dataset.userId || '';
    const originalRole = roleSelect.value;
    roleSelect.disabled = false;

    roleSelect.addEventListener(
      'change',
      () => {
        saveRoleBtn.disabled = roleSelect.value === originalRole;
      },
      { signal }
    );

    saveRoleBtn.addEventListener(
      'click',
      async () => {
        setButtonLoading(saveRoleBtn, true);
        try {
          const response = await fetch(`/api/admin/users/${userId}/role`, {
            method: 'PATCH',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...getCsrfHeaders(),
            },
            body: JSON.stringify({ role: roleSelect.value }),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.error?.message || 'Failed to change role');
          }
          if (signal.aborted || !saveRoleBtn.isConnected) return;
          addToast('User role updated successfully', 'success');
          window.location.reload();
        } catch (err) {
          if (signal.aborted || !saveRoleBtn.isConnected) return;
          const message = err instanceof Error ? err.message : 'Failed to change role';
          addToast(message, 'error');
          setButtonLoading(saveRoleBtn, false);
          saveRoleBtn.disabled = roleSelect.value === originalRole;
        }
      },
      { signal }
    );
  }
});
