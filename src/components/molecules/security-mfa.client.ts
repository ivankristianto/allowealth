import { authClient } from '@/lib/auth/client';
import { setButtonLoading } from '@/lib/client-utils';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { logSecurityActivity } from '@/lib/security-activity.client';
import { addToast } from '@/lib/stores/toastStore';

function requestPassword(
  signal: AbortSignal,
  title: string,
  description: string,
  confirmLabel?: string
): Promise<string | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const cancel = () => resolve(null);
    signal.addEventListener('abort', cancel, { once: true });
    document.addEventListener(
      'mfa:confirm-result',
      (event) => {
        signal.removeEventListener('abort', cancel);
        const detail = (event as CustomEvent).detail;
        resolve(detail?.password || null);
      },
      { once: true, signal }
    );
    document.dispatchEvent(
      new CustomEvent('mfa:open-confirm', {
        detail: { title, description, confirmLabel },
      })
    );
  });
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (
    error &&
    !(error instanceof TypeError) &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  return fallback;
}

function initSecurityMfaClient(signal: AbortSignal) {
  const card = document.querySelector<HTMLElement>('[data-mfa-card]');
  if (!card) return;

  card.addEventListener(
    'click',
    async (event) => {
      const target = event.target as HTMLElement;
      const actionElement = target.closest<HTMLButtonElement>('[data-action]');
      const action = actionElement?.dataset.action;

      if (!action) return;

      try {
        if (action === 'enable-mfa' || action === 'replace-authenticator') {
          document.dispatchEvent(
            new CustomEvent('mfa:open-setup', {
              detail: { replace: action === 'replace-authenticator' },
            })
          );
          return;
        }

        if (action === 'disable-mfa') {
          const password = await requestPassword(
            signal,
            'Turn off two-step verification',
            'Enter your account password to turn off two-step verification.',
            'Turn off'
          );
          if (!password) return;
          setButtonLoading(actionElement, true);

          const result = await authClient.twoFactor.disable({ password });
          if (result.error) {
            throw result.error;
          }
          await logSecurityActivity({ type: 'mfa_disabled' });

          addToast('Two-step verification is off.', 'success');
          window.setTimeout(() => window.location.reload(), 300);
          return;
        }

        if (action === 'regenerate-backup-codes') {
          const password = await requestPassword(
            signal,
            'Make new backup codes',
            'Enter your account password. Your old codes stop working.',
            'Make new codes'
          );
          if (!password) return;
          setButtonLoading(actionElement, true);

          const result = await authClient.twoFactor.generateBackupCodes({ password });
          if (result.error) {
            throw result.error;
          }

          const backupCodes = result.data?.backupCodes;

          if (!Array.isArray(backupCodes)) {
            throw new Error('Backup codes not returned by server');
          }
          await logSecurityActivity({ type: 'mfa_backup_codes_regenerated' });

          addToast('New backup codes are ready.', 'success');
          document.dispatchEvent(
            new CustomEvent('mfa:show-backup-codes', {
              detail: { backupCodes },
            })
          );
          return;
        }
      } catch (error) {
        const message = getErrorMessage(error, 'That did not work. Try again.');
        addToast(message, 'error');
        setButtonLoading(actionElement, false);
      }
    },
    { signal }
  );

  document.addEventListener(
    'mfa:backup-codes-modal-closed',
    () => {
      window.location.reload();
    },
    { signal }
  );
}

onPageReady(initSecurityMfaClient);
