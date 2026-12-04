/**
 * /forecast island group: reloads the summary, charts and ledger after an assumption is saved.
 */

import { createIslandGroup } from '@/lib/islands/island-group.client';
import { dispatchReinitEvent } from '@/lib/utils/dom';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { FORECAST_ASSUMPTIONS_SAVED } from '@/lib/forecast/assumptions';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { renderLedger } from './ForecastLedger.client';

type RegionName = 'summary' | 'trajectory' | 'gains' | 'ledger';

function pageCurrency(): Currency {
  const value = document.querySelector<HTMLElement>('[data-forecast-page]')?.dataset.currency;
  return value && isValidCurrency(value) ? value : 'IDR';
}

const islands = createIslandGroup<RegionName>({
  endpoint: '/api/forecast',
  regions: {
    summary: {},
    trajectory: {},
    gains: {},
    ledger: { render: renderLedger },
  },
  currency: pageCurrency,
});

onPageReady((signal) => {
  if (!document.querySelector('[data-forecast-page]')) return;
  signal.addEventListener('abort', () => islands.abort());
  document.addEventListener(
    FORECAST_ASSUMPTIONS_SAVED,
    () => {
      islands
        .refresh(new URLSearchParams())
        .then((result) => {
          // Both chart cards were swapped; one event re-creates them and destroys the old charts
          if (result.status === 'rendered') dispatchReinitEvent('charts:reinit');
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
