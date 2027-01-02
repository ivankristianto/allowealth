import { describe, expect, it } from 'bun:test';
import { pageQueryFor } from '@/components/organisms/accounts-page-query';
import {
  LONG_PRESS_EVENT,
  SWIPE_DELETE_EVENT,
} from '@/components/molecules/TransactionSwipe.client';
import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { pageForStep, PAGINATION_STEPS } from '@/lib/ui/pagination';
import { buildBudgetUrlForPeriod } from '@/lib/utils/budget-period';
import {
  emptyNarrowingFilters,
  writeTransactionListParams,
} from '@/lib/utils/transaction-filter-chips';
import { LIVE_EVENTS, stepTarget } from './live-page-names';
import { addressForPeriod, pageKey, transactionsAddress } from './pages';
import { activeCurrencyOf, isoMonthOf, offlineCopyHeader, readOfflineCopyHeader } from './request';

const at = (path: string) => new URL(path, 'http://localhost');

describe('addresses in the offline copy', () => {
  it('names each page the way the live page does', () => {
    for (const [type, page] of [
      ['income', 1],
      ['expense', 3],
    ] as const) {
      const live = new URLSearchParams();
      writeTransactionListParams(live, {
        ...emptyNarrowingFilters(),
        type,
        month: '11-2026',
        page,
      });
      expect(transactionsAddress(type, '11-2026', page)).toBe(`/transactions?${live}`);
    }
    expect(addressForPeriod(at('/transactions?type=income'), '11-2026', '2026-12')).toBe(
      transactionsAddress('income', '11-2026')
    );
    expect(addressForPeriod(at('/budget'), '2026-09', '2026-12')).toBe(
      buildBudgetUrlForPeriod('2026-09')
    );
    const past = pageQueryFor('2026-09', new URLSearchParams(), '2026-12');
    expect(addressForPeriod(at('/accounts'), '2026-09', '2026-12')).toBe(`/accounts?${past}`);
    expect(addressForPeriod(at('/accounts?year=2026&month=9'), '2026-12', '2026-12')).toBe(
      '/accounts'
    );
  });

  it('uses the event names and page steps of the live pages', () => {
    expect(LIVE_EVENTS).toEqual({
      periodChange: PERIOD_CHANGE_EVENT,
      swipeDelete: SWIPE_DELETE_EVENT,
      longPress: LONG_PRESS_EVENT,
    });
    for (const step of PAGINATION_STEPS) {
      expect(stepTarget(step, 3, 5)).toBe(pageForStep(step, { page: 3, totalPages: 5 })!);
    }
  });

  it('finds a page whatever the order of its parameters', () => {
    expect(pageKey('USD', '/budget?month=11&year=2026')).toBe(
      pageKey('USD', '/budget?year=2026&month=11')
    );
  });
});

describe('the request that renders a page for the copy', () => {
  it('carries the currency and months, and leaves the cookie alone', () => {
    const offlineCopy = readOfflineCopyHeader(
      offlineCopyHeader({ currency: 'USD', months: ['2026-12', '2026-11'] })
    );
    const cookies = { get: () => ({ value: 'IDR' }) };

    expect(offlineCopy).toEqual({ currency: 'USD', months: ['2026-12', '2026-11'] });
    expect(activeCurrencyOf({ locals: { offlineCopy }, cookies })).toBe('USD');
    expect(activeCurrencyOf({ locals: {}, cookies })).toBe('IDR');
    expect(readOfflineCopyHeader(null)).toBeUndefined();
  });

  it('reads both ways a month is written', () => {
    expect(['12-2026', '2026-12'].map(isoMonthOf)).toEqual(['2026-12', '2026-12']);
  });
});
