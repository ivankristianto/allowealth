import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import type { ReportState } from '@/lib/reporting/report-state';

export function confirmReportSelector({ range, period }: ReportState): void {
  const focused = document.activeElement;
  const selector = focused?.closest('[data-report-selector]');
  document
    .querySelectorAll<HTMLElement>('[data-report-selector] [data-period-range]')
    .forEach((panel) => {
      panel.hidden = panel.dataset.periodRange !== range;
    });
  document
    .querySelectorAll<HTMLElement>('[data-report-selector] [data-range]')
    .forEach((button) => {
      const active = button.dataset.range === range;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('bg-surface', active);
      button.classList.toggle('shadow', active);
      button.classList.toggle('text-primary', active);
      button.classList.toggle('text-ink-muted', !active);
      button.classList.toggle('hover:text-ink', !active);
    });
  window.dispatchEvent(
    new CustomEvent(PERIOD_CHANGE_EVENT, { detail: { period, confirmed: true } })
  );
  if (selector && (focused?.matches(':disabled') || focused?.closest('[hidden]'))) {
    selector
      .querySelector<HTMLElement>('[data-period-range]:not([hidden]) [data-period-trigger]')
      ?.focus();
  }
}
