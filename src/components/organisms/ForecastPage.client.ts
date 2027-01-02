import { createIslandGroup } from '@/lib/islands/island-group.client';
import { isValidCurrency } from '@/lib/constants/currency';
import { FORECAST_ASSUMPTIONS_SAVED } from '@/lib/forecast/assumptions';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { renderLedger } from './ForecastLedger.client';

onPageReady((signal) => {
  const page = document.querySelector<HTMLElement>('[data-forecast-page]');
  if (!page) return;

  const currency = page.dataset.currency;
  const islands = createIslandGroup({
    endpoint: '/api/forecast',
    regions: {
      assumptions: { busy: false },
      summary: {},
      trajectory: {},
      gains: {},
      ledger: { render: renderLedger },
    },
    currency: () => (currency && isValidCurrency(currency) ? currency : 'IDR'),
    root: page,
    requireAll: true,
  });
  signal.addEventListener('abort', () => islands.abort(), { once: true });

  const controls = page.querySelector<HTMLElement>('[data-forecast-chart-controls]');
  const view = page.querySelector<HTMLSelectElement>('[data-forecast-view]');
  const range = page.querySelector<HTMLSelectElement>('[data-forecast-range-control]');
  const month = page.querySelector<HTMLSelectElement>('[data-forecast-month-control]');
  const prev = page.querySelector<HTMLButtonElement>('[data-forecast-prev]');
  const next = page.querySelector<HTMLButtonElement>('[data-forecast-next]');
  const inspector = page.querySelector<HTMLElement>('[data-forecast-inspector]');
  const comparisonCopy = page.querySelectorAll<HTMLElement>('[data-forecast-copy]');
  const balancePanel = islands.region('trajectory');
  const gainsPanel = page.querySelector<HTMLElement>('[data-forecast-gains-panel]');
  if (
    !controls ||
    !view ||
    !range ||
    !month ||
    !prev ||
    !next ||
    !inspector ||
    !balancePanel ||
    !gainsPanel
  )
    return;

  const currentRange = () =>
    page.querySelector<HTMLElement>(
      `[data-forecast-comparison="${view.value}"] [data-forecast-range="${range.value}"]`
    );

  const showMonth = () => {
    const activeRange = currentRange();
    if (!activeRange) return;
    const marker = activeRange.querySelector('[data-forecast-marker]');
    for (const row of activeRange.querySelectorAll<HTMLElement>('[data-forecast-month]')) {
      row.hidden = row.dataset.forecastMonth !== month.value;
      if (!row.hidden) {
        marker?.setAttribute('x1', row.dataset.monthX ?? '0');
        marker?.setAttribute('x2', row.dataset.monthX ?? '0');
      }
    }
    prev.disabled = month.selectedIndex <= 0;
    next.disabled = month.selectedIndex >= month.length - 1;
  };

  const syncComparisonControls = () => {
    const gains = view.value === 'gains';
    const panel = gains ? gainsPanel : balancePanel;
    const comparison = panel.querySelector<HTMLElement>('[data-forecast-comparison]');
    balancePanel.hidden = gains;
    gainsPanel.hidden = !gains;
    controls.hidden = !comparison;
    for (const copy of comparisonCopy) copy.hidden = copy.dataset.forecastCopy !== view.value;
    inspector.hidden = !comparison;
    if (!comparison) return;

    const savedMonth = month.value;
    const activeRange = currentRange();
    for (const element of comparison.querySelectorAll<HTMLElement>('[data-forecast-range]')) {
      element.hidden = element !== activeRange;
    }
    const options = activeRange?.querySelector<HTMLSelectElement>('[data-forecast-month-options]');
    month.replaceChildren(
      ...Array.from(options?.options ?? [], (option) => option.cloneNode(true))
    );
    const selected = Array.from(month.options).some((option) => option.value === savedMonth)
      ? savedMonth
      : (comparison.dataset.latestMonth ?? '');
    month.value = selected;
    if (month.selectedIndex === -1) month.selectedIndex = 0;
    showMonth();
  };

  const step = (button: HTMLButtonElement, amount: number) => {
    month.selectedIndex += amount;
    showMonth();
    if (button.disabled) month.focus();
  };

  view.addEventListener('change', syncComparisonControls, { signal });
  range.addEventListener('change', syncComparisonControls, { signal });
  month.addEventListener('change', showMonth, { signal });
  prev.addEventListener('click', () => step(prev, -1), { signal });
  next.addEventListener('click', () => step(next, 1), { signal });
  syncComparisonControls();

  document.addEventListener(
    FORECAST_ASSUMPTIONS_SAVED,
    () => {
      islands
        .refresh(new URLSearchParams())
        .then((result) => {
          if (result.status === 'rendered') syncComparisonControls();
        })
        .catch(() => {
          addToast(
            'Could not reload the forecast. Refresh the page to see the new figures.',
            'error'
          );
        });
    },
    { signal }
  );
});
