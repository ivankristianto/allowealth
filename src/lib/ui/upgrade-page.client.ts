import { getCsrfToken } from '@/lib/csrf-client';
import { onPageReady } from '@/lib/page-lifecycle.client';

type State = 'loading' | 'uptodate' | 'idle' | 'running' | 'success' | 'error';

onPageReady((signal) => {
  const page = document.querySelector('[data-upgrade]');
  if (!page) return;

  const show = (state: State) => {
    const states: State[] = ['loading', 'uptodate', 'idle', 'running', 'success', 'error'];
    for (const s of states) {
      const el = page.querySelector(`#state-${s}`);
      if (el) el.classList.toggle('hidden', s !== state);
    }
  };

  async function checkStatus() {
    const res = await fetch('/api/admin/upgrade/status', { signal });
    if (!res.ok) throw new Error('Failed to fetch status');
    const json = (await res.json()) as {
      data: { pending: boolean; applied: number; expected: number };
    };
    return json.data;
  }

  async function runUpgrade() {
    show('running');
    try {
      const res = await fetch('/api/admin/upgrade/run', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken() ?? '',
        },
      });

      if (res.status === 501) {
        const json = (await res.json()) as { error: { message: string } };
        if (!signal.aborted) showError(json.error?.message ?? 'Not supported in this deployment');
        return;
      }

      const json = (await res.json()) as {
        success: boolean;
        data?: { success: boolean };
        error?: { message: string };
      };

      if (signal.aborted) return;
      if (json.success) {
        show('success');
        document.querySelector<HTMLElement>('#state-success a')?.focus();
        startCountdown();
      } else {
        showError(json.error?.message ?? 'Unknown error');
      }
    } catch (err) {
      if (signal.aborted) return;
      showError(err instanceof Error ? err.message : String(err));
    }
  }

  function showError(message: string, details?: string) {
    const msgEl = document.getElementById('error-message');
    const detailEl = document.getElementById('error-details');
    if (msgEl) msgEl.textContent = message;
    if (detailEl) detailEl.textContent = details ?? message;
    show('error');
    document.getElementById('upgrade-retry-button')?.focus();
  }

  function startCountdown() {
    let n = 3;
    const el = document.getElementById('countdown');
    const interval = setInterval(() => {
      n--;
      if (el) el.textContent = String(n);
      if (n <= 0) {
        clearInterval(interval);
        window.location.href = '/admin';
      }
    }, 1000);
    signal.addEventListener('abort', () => clearInterval(interval), { once: true });
  }

  // Boot: check status on load
  (async () => {
    try {
      const status = await checkStatus();
      if (signal.aborted) return;
      if (!status.pending) {
        show('uptodate');
      } else {
        const counts = document.getElementById('status-counts');
        if (counts) {
          counts.textContent = `Applied: ${status.applied} / Expected: ${status.expected}`;
        }
        show('idle');
      }
    } catch {
      if (!signal.aborted) show('idle');
    }
  })();

  // Button handlers
  document.getElementById('upgrade-run-button')?.addEventListener('click', runUpgrade, { signal });
  document.getElementById('upgrade-retry-button')?.addEventListener(
    'click',
    () => {
      show('idle');
      document.getElementById('upgrade-run-button')?.focus();
    },
    { signal }
  );
});
