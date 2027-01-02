import QRCode from 'qrcode';
import { authClient } from '@/lib/auth/client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { logSecurityActivity } from '@/lib/security-activity.client';
import { addToast } from '@/lib/stores/toastStore';

function getAuthErrorMessage(error: unknown, fallbackMessage: string): string {
  if (
    error &&
    !(error instanceof TypeError) &&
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

function initMfaSetupModal(signal: AbortSignal) {
  document
    .querySelectorAll<HTMLElement>('[data-mfa-setup-modal-container]')
    .forEach((container) => {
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
      let opening: symbol | undefined;
      const isCurrentOpening = (activeOpening: symbol | undefined) =>
        modal.open && opening === activeOpening && !signal.aborted;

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

      const clearError = () => {
        passwordInput.removeAttribute('aria-invalid');
        codeInput.removeAttribute('aria-invalid');
        if (!errorEl) return;
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      };

      const showError = (message: string, input: HTMLInputElement) => {
        if (errorEl) {
          errorEl.classList.remove('hidden');
          errorEl.textContent = message;
        }
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      };

      const resetModal = () => {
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
        const activeOpening = Symbol();
        opening = activeOpening;
        resetModal();
        setStep('credentials');
        modal.showModal();
        requestAnimationFrame(() => {
          if (isCurrentOpening(activeOpening)) passwordInput.focus();
        });
      };

      document.addEventListener(
        'mfa:open-setup',
        (event) => {
          if (modal.open) return;
          replace = (event as CustomEvent).detail?.replace === true;
          if (heading)
            heading.textContent = replace
              ? 'Replace authenticator'
              : 'Turn on two-step verification';
          if (verifyBtn)
            verifyBtn.textContent = replace ? 'Verify and replace' : 'Verify and turn on';
          openSetup();
        },
        { signal }
      );

      cancelSetupBtn?.addEventListener('click', () => {
        modal.close();
      });

      cancelBtn?.addEventListener('click', () => {
        modal.close();
      });

      stepCredentials.addEventListener('submit', async (event) => {
        event.preventDefault();
        const activeOpening = opening;
        if (!isCurrentOpening(activeOpening) || startBtn?.disabled) return;
        clearError();

        const password = passwordInput.value;
        if (!password) {
          showError('Please enter your account password.', passwordInput);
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
            if (!isCurrentOpening(activeOpening)) return;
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
            if (!isCurrentOpening(activeOpening)) return;
            if (result.error) throw result.error;
            const totpSetup = result.data?.method === 'totp' ? result.data : null;
            totpURI = totpSetup?.totpURI;
            backupCodes = totpSetup?.backupCodes ?? [];
          }

          if (!totpURI) {
            throw new Error('Authenticator setup details were not returned.');
          }

          manualCode.textContent = getSecretFromTotpUri(totpURI);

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
              if (!isCurrentOpening(activeOpening)) return;
              qrCodeImg.src = qrDataUrl;
            } catch {
              if (!isCurrentOpening(activeOpening)) return;
              // If QR generation fails, hide the image and show manual code only
              qrCodeImg.classList.add('hidden');
            }
          }

          setStep('setup');
          continueBtn?.focus();
        } catch (error) {
          if (!isCurrentOpening(activeOpening)) return;
          setStep('credentials');
          showError(
            getAuthErrorMessage(error, 'Could not start the setup. Try again.'),
            passwordInput
          );
        } finally {
          if (startBtn && isCurrentOpening(activeOpening)) startBtn.disabled = false;
        }
      });

      continueBtn?.addEventListener('click', () => {
        clearError();
        setStep('verify');
        codeInput.focus();
      });

      stepVerify.addEventListener('submit', async (event) => {
        event.preventDefault();
        const activeOpening = opening;
        if (!isCurrentOpening(activeOpening) || verifyBtn?.disabled) return;
        clearError();

        const code = codeInput.value.trim();
        if (!/^\d{6}$/.test(code)) {
          showError('Please enter a valid 6-digit code.', codeInput);
          return;
        }

        if (verifyBtn) verifyBtn.disabled = true;

        try {
          if (replace) {
            const result = await authClient.$fetch('/two-factor/finish-replacement', {
              method: 'POST',
              body: { setupToken, code },
            });
            if (!isCurrentOpening(activeOpening)) return;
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
          if (!isCurrentOpening(activeOpening)) return;

          modal.close();
          addToast('Two-step verification is on.', 'success');

          document.dispatchEvent(
            new CustomEvent('mfa-setup-complete', {
              detail: {
                backupCodes,
                password: setupPassword,
              },
            })
          );
        } catch (error) {
          if (!isCurrentOpening(activeOpening)) return;
          const message = getAuthErrorMessage(error, 'Failed to verify setup code.');
          showError(message, codeInput);
        } finally {
          if (verifyBtn && isCurrentOpening(activeOpening)) verifyBtn.disabled = false;
        }
      });
    });
}

onPageReady(initMfaSetupModal);
