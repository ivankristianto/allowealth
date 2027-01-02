import { onPageReady } from '@/lib/page-lifecycle.client';

const PKCE_STORAGE_PREFIX = 'mcp-oauth-pkce:';

onPageReady((signal) => {
  const tokenPage = document.getElementById('oauth-token-page');
  if (!tokenPage) return;
  const loadingState = document.getElementById('oauth-token-loading');
  const errorState = document.getElementById('oauth-token-error');
  const errorMessage = document.getElementById('oauth-token-error-message');
  const successState = document.getElementById('oauth-token-success');
  const copyButton = document.getElementById('copy-token-button');
  const tokenInput = document.getElementById('token-value') as HTMLInputElement | null;

  function showError(message: string) {
    loadingState?.classList.add('hidden');
    successState?.classList.add('hidden');
    errorState?.classList.remove('hidden');
    if (errorMessage) {
      errorMessage.textContent = message;
    }
  }

  function parseState(rawState: string): { clientId: string; flowId: string | null } {
    if (!rawState) return { clientId: 'mcp-generic', flowId: null };

    const [clientId, flowId] = rawState.split(':', 2);
    return {
      clientId: clientId || 'mcp-generic',
      flowId: flowId || null,
    };
  }

  async function exchangeAuthorizationCode() {
    if (!tokenPage || !tokenInput) return;

    const code = tokenPage.dataset.code;
    const rawState = tokenPage.dataset.state ?? '';
    const oauthError = tokenPage.dataset.error;

    if (oauthError) {
      showError('Authorization was denied.');
      return;
    }

    if (!code) {
      showError('No authorization code received.');
      return;
    }

    const { clientId, flowId } = parseState(rawState);
    if (!flowId) {
      showError('Missing PKCE session. Start the connection again from Security.');
      return;
    }

    const storageKey = `${PKCE_STORAGE_PREFIX}${flowId}`;
    const codeVerifier = sessionStorage.getItem(storageKey);
    if (!codeVerifier) {
      showError('Missing PKCE verifier. Start the connection again from Security.');
      return;
    }

    const redirectUri = `${window.location.origin}/oauth/display-token`;

    try {
      const response = await fetch('/api/auth/oauth2/token', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: clientId,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
      });

      if (!response.ok) {
        let message = 'Failed to exchange code for token. Try again.';

        try {
          const data = (await response.json()) as {
            error?: string;
            error_description?: string;
            message?: string;
          };
          message = data.error_description || data.message || message;
        } catch {
          // Leave the generic fallback in place when the response isn't JSON.
        }

        showError(message);
        return;
      }

      const data = (await response.json()) as { access_token?: string };
      if (!data.access_token) {
        showError('No access token was returned. Start the connection again.');
        return;
      }

      if (signal.aborted) return;
      sessionStorage.removeItem(storageKey);
      tokenInput.value = data.access_token;
      loadingState?.classList.add('hidden');
      errorState?.classList.add('hidden');
      successState?.classList.remove('hidden');
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (error) {
      if (signal.aborted) return;
      console.error('OAuth token exchange failed:', error instanceof Error ? error.message : error);
      showError('Network error during token exchange. Try again.');
    }
  }

  copyButton?.addEventListener(
    'click',
    async () => {
      if (!tokenInput?.value) return;

      const status = tokenPage.querySelector('[data-token-copy-status]');
      try {
        await navigator.clipboard.writeText(tokenInput.value);
        copyButton.textContent = 'Copied!';
        if (status) status.textContent = 'Access token copied.';
      } catch {
        tokenInput.select();
        if (status) status.textContent = 'Copy the selected token manually.';
      }
    },
    { signal }
  );

  void exchangeAuthorizationCode();
});
