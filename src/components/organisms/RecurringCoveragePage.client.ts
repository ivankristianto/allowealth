import { onPageReady } from '@/lib/page-lifecycle.client';
import { afterOverlayHistory } from '@/lib/ui/overlay-history.client';

function initRecurringCoverage(signal: AbortSignal): void {
  if (!document.querySelector('[data-recurring-coverage]')) return;
  window.addEventListener(
    'recurring:templates-updated',
    async () => {
      await afterOverlayHistory();
      if (signal.aborted) return;
      const { navigate } = await import('astro:transitions/client');
      await navigate(location.pathname + location.search, { history: 'replace' });
    },
    { signal }
  );
}

onPageReady(initRecurringCoverage);
