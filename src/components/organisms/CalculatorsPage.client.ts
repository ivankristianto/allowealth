import { parseCalculatorTab, writeCalculatorTab } from '@/lib/calculators/tabs';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { CALCULATOR_SHOWN } from './calculators/calculator-shell.client';

function initCalculatorsPage(signal: AbortSignal): void {
  const page = document.querySelector('[data-calculator-page]');
  if (!page) return;

  page.addEventListener(
    'tab-change',
    (event) => {
      const tab = parseCalculatorTab((event as CustomEvent<{ tabId: string }>).detail.tabId);
      page.querySelectorAll<HTMLElement>('[role="tabpanel"]').forEach((panel) => {
        panel.hidden = panel.id !== `${tab}-panel`;
      });
      const url = new URL(window.location.href);
      url.search = writeCalculatorTab(new URLSearchParams(), tab).toString();
      window.history.replaceState(window.history.state, '', url);
      document.dispatchEvent(new CustomEvent(CALCULATOR_SHOWN, { detail: tab }));
    },
    { signal }
  );

  window.addEventListener(
    'currency:request',
    () => {
      const url = new URL(window.location.href);
      const tab = parseCalculatorTab(url.searchParams.get('tab'));
      url.search = writeCalculatorTab(new URLSearchParams(), tab).toString();
      window.history.replaceState(window.history.state, '', url);
    },
    { signal }
  );
}

onPageReady(initCalculatorsPage);
