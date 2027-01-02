import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';

document.addEventListener('click', (event) => {
  const range = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-report-selector] [data-range]'
  )?.dataset.range;
  if (range) window.dispatchEvent(new CustomEvent('reportRangeChange', { detail: { range } }));
});

window.addEventListener(PERIOD_CHANGE_EVENT, (event) => {
  const { period, navigator, confirmed } = (event as CustomEvent).detail ?? {};
  if (!confirmed && navigator?.closest('[data-report-selector]')) {
    window.dispatchEvent(new CustomEvent('reportPeriodChange', { detail: { period } }));
  }
});
