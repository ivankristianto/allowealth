import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

function initMfaBackupCodesModal(signal: AbortSignal) {
  document
    .querySelectorAll<HTMLElement>('[data-mfa-backup-modal-container]')
    .forEach((container) => {
      const id = container.dataset.id;
      if (!id) return;

      const modal = document.getElementById(id) as HTMLDialogElement | null;
      const codesList = container.querySelector<HTMLElement>('[data-backup-codes-list]');
      const copyBtn = container.querySelector<HTMLButtonElement>('[data-copy-backup-codes]');
      const downloadBtn = container.querySelector<HTMLButtonElement>(
        '[data-download-backup-codes]'
      );
      const savedCheckbox = container.querySelector<HTMLInputElement>('[data-backup-codes-saved]');
      const closeBtn = container.querySelector<HTMLButtonElement>('[data-close-backup-codes]');

      if (!modal || !codesList || !savedCheckbox || !closeBtn) return;

      let currentCodes: string[] = [];

      const renderCodes = (codes: string[]) => {
        codesList.innerHTML = '';

        for (const code of codes) {
          const codeItem = document.createElement('div');
          codeItem.className =
            'rounded-xl border border-edge bg-surface px-3 py-2 text-center font-mono text-sm font-semibold';
          codeItem.dataset.testid = 'mfa-backup-code';
          codeItem.textContent = code;
          codesList.appendChild(codeItem);
        }
      };

      const openWithCodes = (codes: string[]) => {
        currentCodes = Array.isArray(codes) ? codes : [];
        renderCodes(currentCodes);
        savedCheckbox.checked = false;
        closeBtn.disabled = true;
        modal.showModal();
      };

      document.addEventListener(
        'mfa-setup-complete',
        (event: Event) => {
          const customEvent = event as CustomEvent<{ backupCodes?: string[] }>;
          openWithCodes(customEvent.detail?.backupCodes || []);
        },
        { signal }
      );

      document.addEventListener(
        'mfa:show-backup-codes',
        (event: Event) => {
          const customEvent = event as CustomEvent<{ backupCodes?: string[] }>;
          openWithCodes(customEvent.detail?.backupCodes || []);
        },
        { signal }
      );

      savedCheckbox.addEventListener('change', () => {
        closeBtn.disabled = !savedCheckbox.checked;
      });

      copyBtn?.addEventListener('click', async () => {
        if (currentCodes.length === 0) return;

        try {
          await navigator.clipboard.writeText(currentCodes.join('\n'));
          addToast('Backup codes copied to clipboard.', 'success');
        } catch {
          addToast('Unable to copy backup codes.', 'error');
        }
      });

      downloadBtn?.addEventListener('click', () => {
        if (currentCodes.length === 0) return;

        const text = `allowealth MFA Backup Codes\n\n${currentCodes.join('\n')}\n`;
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = 'allowealth-mfa-backup-codes.txt';
        link.click();

        URL.revokeObjectURL(url);
      });

      closeBtn.addEventListener('click', () => {
        if (!savedCheckbox.checked) return;
        modal.close();
        document.dispatchEvent(new CustomEvent('mfa:backup-codes-modal-closed'));
      });
    });
}

onPageReady(initMfaBackupCodesModal);
