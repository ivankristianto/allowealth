/** Workspace and members settings sections: the workspace form and pending invitations. */

import { DEFAULT_WORKSPACE_TIMEZONE } from '@/lib/constants/workspace-meta-keys';
import { addToast } from '@/lib/stores/toastStore';
import { setButtonLoading } from '@/lib/client-utils';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { reloadKeepingScroll } from '@/lib/ui/reload-keeping-scroll.client';
import { getRuntimeTimeZone } from '@/lib/utils/date';
import { selectTimeZoneOption } from '@/lib/utils/timezone-select.client';

/**
 * Offers the browser's zone while the workspace is still on the UTC default.
 * Only fills the select; nothing is saved until the member clicks Save.
 */
export function bindTimezoneSuggestion(signal?: AbortSignal): void {
  const select = document.getElementById('workspace-timezone') as HTMLSelectElement | null;
  const suggestion = document.querySelector<HTMLElement>('[data-timezone-suggestion]');
  if (!select || !suggestion) return;

  const browserZone = getRuntimeTimeZone();
  if (
    select.dataset.savedTimezone !== DEFAULT_WORKSPACE_TIMEZONE ||
    browserZone === DEFAULT_WORKSPACE_TIMEZONE
  )
    return;

  const zoneLabel = suggestion.querySelector<HTMLElement>('[data-timezone-suggestion-zone]');
  if (zoneLabel) zoneLabel.textContent = browserZone.replaceAll('_', ' ');
  suggestion.classList.remove('hidden');

  suggestion.querySelector<HTMLButtonElement>('[data-timezone-suggestion-apply]')?.addEventListener(
    'click',
    () => {
      selectTimeZoneOption(select, browserZone);
      suggestion.classList.add('hidden');
    },
    { signal }
  );
}

function bindHideDecimalsExamples(signal: AbortSignal): void {
  document.querySelectorAll<HTMLInputElement>('input[name="hideDecimals"]').forEach((toggle) => {
    const example = toggle
      .closest('label')
      ?.querySelector<HTMLElement>('[data-hide-decimals-example]');
    if (!example) return;
    toggle.addEventListener(
      'change',
      () => {
        example.textContent =
          (toggle.checked ? example.dataset.whole : example.dataset.exact) ?? '';
      },
      { signal }
    );
  });
}

function initSettingsPage(signal: AbortSignal) {
  const container = document.querySelector('[data-settings-page]') as HTMLElement | null;
  if (!container) return;

  const isAdmin = container.dataset.isAdmin === 'true';

  // ==================== WORKSPACE SETTINGS FORM ====================
  const saveBtnBottom = document.getElementById('save-settings-btn') as HTMLButtonElement | null;
  const settingsForm = document.getElementById('workspace-settings-form') as HTMLFormElement | null;
  const primaryCurrencySelect = document.getElementById(
    'primary-currency'
  ) as HTMLSelectElement | null;
  const secondaryCurrencySelect = document.getElementById(
    'secondary-currency'
  ) as HTMLSelectElement | null;

  async function handleSave() {
    const allSaveBtns = [saveBtnBottom].filter(Boolean) as HTMLButtonElement[];
    allSaveBtns.forEach((btn) => setButtonLoading(btn, true));

    try {
      const formData = new FormData(settingsForm!);
      const canEditCurrencySettings =
        !primaryCurrencySelect?.disabled && !secondaryCurrencySelect?.disabled;

      const payload: Record<string, unknown> = {
        weekStart: formData.get('weekStart'),
        timezone: formData.get('timezone'),
      };
      if (settingsForm!.querySelector('[data-hide-decimals-list]')) {
        payload.hideDecimals = formData.getAll('hideDecimals');
      }
      if (canEditCurrencySettings) {
        payload.currency = primaryCurrencySelect?.value ?? formData.get('currency');
        payload.secondaryCurrency = secondaryCurrencySelect?.value ?? '';
      }

      // Include workspace name only if admin
      if (isAdmin) {
        const workspaceName = formData.get('workspaceName');
        if (workspaceName) {
          payload.name = workspaceName;
        }
      }

      const response = await fetch('/api/workspace/settings', {
        method: 'PUT',
        headers: getCsrfHeaders({
          'Content-Type': 'application/json',
        }),
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        const hidden: string[] = result.data?.settings?.hideDecimals ?? [];
        if (hidden.length > 0) document.documentElement.dataset.hideDecimals = hidden.join(' ');
        else delete document.documentElement.dataset.hideDecimals;
        addToast('Settings saved successfully!', 'success');
      } else {
        const errorMessage = result.error?.message || 'Failed to save settings. Please try again.';
        addToast(errorMessage, 'error');
      }
    } catch (error) {
      console.error('Settings update error:', error);
      addToast('An error occurred. Please check your connection and try again.', 'error');
    } finally {
      allSaveBtns.forEach((btn) => setButtonLoading(btn, false));
    }
  }

  bindTimezoneSuggestion(signal);
  bindHideDecimalsExamples(signal);

  if (saveBtnBottom && settingsForm) {
    saveBtnBottom.addEventListener('click', handleSave);
    // Enter in a field submits the form; save via the API instead of a native submission
    settingsForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void handleSave();
    });
  }

  if (primaryCurrencySelect && secondaryCurrencySelect) {
    const syncSecondaryCurrencyOptions = () => {
      const selectedPrimary = primaryCurrencySelect.value;
      for (const option of Array.from(secondaryCurrencySelect.options)) {
        if (option.value === '') continue;
        option.hidden = option.value === selectedPrimary;
      }
      if (secondaryCurrencySelect.value === selectedPrimary) {
        secondaryCurrencySelect.value = '';
      }
    };

    primaryCurrencySelect.addEventListener('change', syncSecondaryCurrencyOptions);
    syncSecondaryCurrencyOptions();
  }

  // ==================== CANCEL INVITATION ====================
  const cancelInvitationModal = document.getElementById(
    'cancel-invitation-modal'
  ) as HTMLDialogElement | null;
  const invitationEmailDisplay = cancelInvitationModal?.querySelector(
    '[data-invitation-email-display]'
  );
  const confirmCancelBtn = cancelInvitationModal?.querySelector(
    '[data-confirm-cancel-invitation]'
  ) as HTMLButtonElement | null;

  document.querySelectorAll('[data-cancel-invitation]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const invitationId = btn.getAttribute('data-invitation-id');
      const invitationEmail = btn.getAttribute('data-invitation-email');

      if (
        invitationId &&
        invitationEmail &&
        invitationEmailDisplay &&
        confirmCancelBtn &&
        cancelInvitationModal
      ) {
        invitationEmailDisplay.textContent = invitationEmail;
        confirmCancelBtn.setAttribute('data-canceling-invitation-id', invitationId);
        cancelInvitationModal.showModal();
      }
    });
  });

  if (confirmCancelBtn && cancelInvitationModal) {
    confirmCancelBtn.addEventListener('click', async () => {
      const invitationId = confirmCancelBtn.getAttribute('data-canceling-invitation-id');
      if (!invitationId) return;

      setButtonLoading(confirmCancelBtn, true);

      try {
        const response = await fetch(`/api/workspace/invitations?invitationId=${invitationId}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: getCsrfHeaders(),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.error?.message || 'Failed to cancel invitation');
        }

        addToast('Invitation cancelled', 'success');
        cancelInvitationModal.close();

        const invitationRow = document.querySelector(
          `[data-invitation-item][data-invitation-id="${invitationId}"]`
        );
        if (invitationRow) {
          invitationRow.remove();
        }

        const remainingInvitations = document.querySelectorAll('[data-invitation-item]');
        if (remainingInvitations.length === 0) {
          const invitationsList = document.querySelector('[data-invitations-list]');
          if (invitationsList) {
            invitationsList.parentElement?.remove();
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to cancel invitation';
        addToast(message, 'error');
      } finally {
        setButtonLoading(confirmCancelBtn, false);
      }
    });
  }

  document.querySelectorAll<HTMLButtonElement>('[data-open-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.openModal;
      if (!modalId) return;
      (document.getElementById(modalId) as HTMLDialogElement | null)?.showModal();
    });
  });

  document.addEventListener('invitation:created', () => void reloadKeepingScroll(), { signal });
}

onPageReady(initSettingsPage);
