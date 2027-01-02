import { onPageReady } from '@/lib/page-lifecycle.client';

const monthTabs = (chart: Element) => [
  ...chart.querySelectorAll<HTMLButtonElement>('[data-balance-month]'),
];

function showMonth(chart: Element, chosen: HTMLButtonElement): void {
  for (const tab of monthTabs(chart)) {
    tab.setAttribute('aria-selected', String(tab === chosen));
    tab.tabIndex = tab === chosen ? 0 : -1;
  }
  for (const panel of chart.querySelectorAll<HTMLElement>('[data-balance-breakdown]')) {
    panel.hidden = panel.dataset.balanceBreakdown !== chosen.dataset.balanceMonth;
  }
}

function tabForKey(tabs: HTMLButtonElement[], from: HTMLButtonElement, key: string) {
  const index = tabs.indexOf(from);
  switch (key) {
    case 'ArrowLeft':
      return tabs[index - 1];
    case 'ArrowRight':
      return tabs[index + 1];
    case 'Home':
      return tabs[0];
    case 'End':
      return tabs.at(-1);
    default:
      return undefined;
  }
}

export function initAccountBalanceHistory(): void {
  onPageReady(() => {
    const chart = document.querySelector('[data-balance-history]');
    if (!chart) return;
    const tabFrom = (event: Event) =>
      (event.target as Element).closest<HTMLButtonElement>('[data-balance-month]');

    chart.addEventListener('click', (event) => {
      const tab = tabFrom(event);
      if (tab) showMonth(chart, tab);
    });
    chart.addEventListener('keydown', (event) => {
      const tab = tabFrom(event);
      if (!tab) return;
      const next = tabForKey(monthTabs(chart), tab, (event as KeyboardEvent).key);
      if (!next) return;
      event.preventDefault();
      showMonth(chart, next);
      next.focus();
    });
  });
}
