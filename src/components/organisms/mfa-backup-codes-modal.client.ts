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
      const codeTemplate = container.querySelector<HTMLTemplateElement>(
        '[data-backup-code-template]'
      );
      const copyBtn = container.querySelector<HTMLButtonElement>('[data-copy-backup-codes]');
      const downloadBtn = container.querySelector<HTMLButtonElement>(
        '[data-download-backup-codes]'
      );
      const savedCheckbox = container.querySelector<HTMLInputElement>('[data-backup-codes-saved]');
      const closeBtn = container.querySelector<HTMLButtonElement>('[data-close-backup-codes]');

      if (!modal || !codesList || !savedCheckbox || !closeBtn) return;

      let currentCodes: string[] = [];

      const renderCodes = (codes: string[]) => {
        const row = codeTemplate?.content.firstElementChild;
        if (!row) return;
        codesList.replaceChildren(
          ...codes.map((code) => {
            const item = row.cloneNode(true);
            item.textContent = code;
            return item;
          })
        );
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
