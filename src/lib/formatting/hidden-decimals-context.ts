import { AsyncLocalStorage } from 'node:async_hooks';
import type { Currency } from '@/lib/constants/currency';
import { setHiddenDecimalsSource } from './currency-core';

const NO_CURRENCIES: readonly Currency[] = [];
const hiddenDecimals = new AsyncLocalStorage<readonly Currency[]>();

setHiddenDecimalsSource(() => hiddenDecimals.getStore() ?? NO_CURRENCIES);

export function withHiddenDecimals<T>(currencies: readonly Currency[], run: () => T): T {
  return hiddenDecimals.run(currencies, run);
}
