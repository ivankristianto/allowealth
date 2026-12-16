import QRCode from 'qrcode';
import { authClient } from '@/lib/auth/client';
import { logSecurityActivity } from '@/lib/security-activity.client';
import { addToast } from '@/lib/stores/toastStore';

const initializedContainers = new WeakSet<Element>();

function getAuthErrorMessage(error: unknown, fallbackMessage: string): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  if (error && typeof error === 'object' && 'error' in error) {
    const nestedError = error.error;
    if (
      nestedError &&
      typeof nestedError === 'object' &&
      'message' in nestedError &&
      typeof nestedError.message === 'string'
    ) {
      return nestedError.message;
    }
  }

  if (
    error &&
    typeof error === 'object' &&
    'statusText' in error &&
    typeof error.statusText === 'string'
  ) {
    return error.statusText;
  }

  return fallbackMessage;
}

function getSecretFromTotpUri(totpURI: string): string {
  try {
    const parsedURL = new URL(totpURI);
    return parsedURL.searchParams.get('secret') ?? '';
  } catch {
    return '';
  }
}

function initMfaSetupModal() {
  document
    .querySelectorAll<HTMLElement>('[data-mfa-setup-modal-container]')
    .forEach((container) => {
      if (initializedContainers.has(container)) return;
      initializedContainers.add(container);

      const id = container.dataset.id;
      if (!id) return;

      const modal = document.getElementById(id) as HTMLDialogElement | null;
      const stepCredentials = container.querySelector<HTMLFormElement>('[data-step="credentials"]');
      const stepLoading = container.querySelector<HTMLElement>('[data-step="loading"]');
      const stepSetup = container.querySelector<HTMLElement>('[data-step="setup"]');
      const stepVerify = container.querySelector<HTMLFormElement>('[data-step="verify"]');
      const manualCode = container.querySelector<HTMLElement>('[data-manual-code]');
      const qrCodeImg = container.querySelector<HTMLImageElement>('[data-qr-code]');
      const passwordInput = container.querySelector<HTMLInputElement>('input[name="password"]');
      const passwordError = container.querySelector<HTMLElement>('[data-mfa-password-error]');
      const codeInput = container.querySelector<HTMLInputElement>('input[name="code"]');
      const errorEl = container.querySelector<HTMLElement>('[data-mfa-error]');
      const cancelSetupBtn = container.querySelector<HTMLButtonElement>('[data-mfa-cancel-setup]');
      const cancelBtn = container.querySelector<HTMLButtonElement>('[data-mfa-cancel]');
      const startBtn = container.querySelector<HTMLButtonElement>('[data-mfa-start]');
      const continueBtn = container.querySelector<HTMLButtonElement>('[data-mfa-continue]');
      const verifyBtn = container.querySelector<HTMLButtonElement>('[data-mfa-verify-btn]');

      if (
        !modal ||
        !stepCredentials ||
        !stepLoading ||
        !stepSetup ||
        !stepVerify ||
        !manualCode ||
        !passwordInput ||
        !codeInput
      ) {
        return;
      }

      const heading = container.querySelector('[data-mfa-heading]');
      let replace = false;
      let setupToken = '';
      let setupPassword = '';
      let backupCodes: string[] = [];

      const setStep = (step: 'credentials' | 'loading' | 'setup' | 'verify') => {
        stepCredentials.classList.toggle('hidden', step !== 'credentials');
        stepLoading.classList.toggle('hidden', step !== 'loading');
        stepSetup.classList.toggle('hidden', step !== 'setup');
        stepVerify.classList.toggle('hidden', step !== 'verify');
      };

      const clearPasswordError = () => {
        if (!passwordError) return;
        passwordError.textContent = '';
        passwordError.classList.add('hidden');
      };

      const showPasswordError = (message: string) => {
        if (!passwordError) return;
        passwordError.textContent = message;
        passwordError.classList.remove('hidden');
      };

      const clearError = () => {
        if (!errorEl) return;
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      };

      const showError = (message: string) => {
        if (!errorEl) return;
        errorEl.textContent = message;
        errorEl.classList.remove('hidden');
      };

      const resetModal = () => {
        clearPasswordError();
        clearError();
        setupPassword = '';
        setupToken = '';
        backupCodes = [];
        passwordInput.value = '';
        codeInput.value = '';
        manualCode.textContent = '';
        if (qrCodeImg) {
          qrCodeImg.src = '';
          qrCodeImg.classList.remove('hidden');
        }
        startBtn?.removeAttribute('disabled');
        verifyBtn?.removeAttribute('disabled');
      };

      const openSetup = () => {
        resetModal();
        setStep('credentials');
        modal.showModal();
        requestAnimationFrame(() => passwordInput.focus());
      };

      document.addEventListener('mfa:open-setup', (event) => {
        replace = (event as CustomEvent).detail?.replace === true;
        if (heading)
          heading.textContent = replace
            ? 'Replace Authenticator'
            : 'Enable Multi-Factor Authentication';
        if (verifyBtn) verifyBtn.textContent = replace ? 'Verify & Replace' : 'Verify & Enable';
        openSetup();
      });

      cancelSetupBtn?.addEventListener('click', () => {
        modal.close();
      });

      cancelBtn?.addEventListener('click', () => {
        modal.close();
      });

      stepCredentials.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearPasswordError();
        clearError();

        const password = passwordInput.value;
        if (!password) {
          showPasswordError('Please enter your account password.');
          return;
        }

        if (startBtn) startBtn.disabled = true;
        setupPassword = replace ? '' : password;
        setStep('loading');

        try {
          let totpURI: string | undefined;
          if (replace) {
            const result = await authClient.$fetch<{ setupToken: string; totpURI: string }>(
              '/two-factor/start-replacement',
              { method: 'POST', body: { password } }
            );
            if (result.error) throw result.error;
            passwordInput.value = '';
            setupToken = result.data.setupToken;
            totpURI = result.data.totpURI;
          } else {
            const result = await authClient.twoFactor.enable({
              password,
              issuer: 'Allowealth',
              method: 'totp',
            });
            if (result.error) throw result.error;
            const totpSetup = result.data?.method === 'totp' ? result.data : null;
            totpURI = totpSetup?.totpURI;
            backupCodes = totpSetup?.backupCodes ?? [];
          }

          if (!totpURI) {
            throw new Error('Authenticator setup details were not returned.');
          }

          manualCode.textContent = getSecretFromTotpUri(totpURI);

          // Generate QR code from TOTP URI
          if (qrCodeImg) {
            try {
              const qrDataUrl = await QRCode.toDataURL(totpURI, {
                width: 192,
                margin: 2,
                color: {
                  dark: '#000000',
                  light: '#ffffff',
                },
              });
              qrCodeImg.src = qrDataUrl;
            } catch {
              // If QR generation fails, hide the image and show manual code only
              qrCodeImg.classList.add('hidden');
            }
          }

          setStep('setup');
        } catch (error) {
          setStep('credentials');
          showPasswordError(getAuthErrorMessage(error, 'Failed to initialize MFA setup.'));
        } finally {
          if (startBtn) startBtn.disabled = false;
        }
      });

      continueBtn?.addEventListener('click', () => {
        clearError();
        setStep('verify');
        codeInput.focus();
      });

      stepVerify.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearError();

        const code = codeInput.value.trim();
        if (!/^\d{6}$/.test(code)) {
          showError('Please enter a valid 6-digit code.');
          return;
        }

        if (verifyBtn) verifyBtn.disabled = true;

        try {
          if (replace) {
            const result = await authClient.$fetch('/two-factor/finish-replacement', {
              method: 'POST',
              body: { setupToken, code },
            });
            if (result.error) throw result.error;
            resetModal();
            modal.close();
            addToast('Authenticator replaced.', 'success');
            return;
          }
          const result = await authClient.twoFactor.verifyTotp({ code });
          if (result.error) {
            throw result.error;
          }
          await logSecurityActivity({ type: 'mfa_enabled' });

          modal.close();
          addToast('MFA enabled successfully.', 'success');

          document.dispatchEvent(
            new CustomEvent('mfa-setup-complete', {
              detail: {
                backupCodes,
                password: setupPassword,
              },
            })
          );
        } catch (error) {
          const message = getAuthErrorMessage(error, 'Failed to verify setup code.');
          showError(message);
        } finally {
          if (verifyBtn) verifyBtn.disabled = false;
        }
      });
    });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMfaSetupModal);
} else {
  initMfaSetupModal();
}

document.addEventListener('astro:page-load', initMfaSetupModal);
