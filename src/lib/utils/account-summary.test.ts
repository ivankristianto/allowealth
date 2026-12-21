import { describe, expect, it } from 'bun:test';
import {
  accountDetailItems,
  accountSummaryItems,
  balanceGap,
  expectedBalance,
  ledgerNetUntil,
} from './account-summary';

describe('accountSummaryItems', () => {
  it('leads with net worth per currency, then assets and debt in ink', () => {
    const items = accountSummaryItems(
      [
        { currency: 'IDR', amount: 538_800_000 },
        { currency: 'USD', amount: 4_500 },
      ],
      [{ currency: 'IDR', amount: 515_600_000 }]
    );

    expect(items.map((item) => item.key)).toEqual(['net-worth', 'assets', 'debt']);
    expect(items[0].amounts).toEqual([
      { currency: 'IDR', amount: 23_200_000 },
      { currency: 'USD', amount: 4_500 },
    ]);
    expect(items[2].amounts).toEqual([{ currency: 'IDR', amount: -515_600_000 }]);
    expect(items.every((item) => item.tone === undefined)).toBe(true);
  });

  it('leaves debt out when nothing is owed', () => {
    const items = accountSummaryItems([{ currency: 'IDR', amount: 100 }], []);
    expect(items.map((item) => item.key)).toEqual(['net-worth', 'assets']);
  });
});

describe('balanceGap', () => {
  it('is the recorded balance minus the calculated one, in whole cents', () => {
    expect(balanceGap(18_450_000, 17_950_000)).toBe(500_000);
    expect(balanceGap(100.1, 100.3)).toBe(-0.2);
    expect(balanceGap(100.1, 100.1)).toBe(0);
    expect(balanceGap(100, null)).toBe(0);
  });
});

describe('accountDetailItems', () => {
  it('shows what a debt owes as a positive amount and signs money out', () => {
    const items = accountDetailItems(425_000_000, 1_000, 9_000, 'IDR', true);
    expect(items.map((item) => [item.label, item.amounts?.[0].amount])).toEqual([
      ['Owed', 425_000_000],
      ['Money in', 1_000],
      ['Money out', -9_000],
    ]);
  });

  it('labels a card that holds a credit instead of calling it owed', () => {
    const [balance] = accountDetailItems(-100_000, 0, 0, 'IDR', true, true);
    expect([balance?.label, balance?.amounts?.[0].amount]).toEqual(['In credit', 100_000]);
  });
});

describe('expectedBalance', () => {
  it('adds the net to a cash account and subtracts it from a debt', () => {
    expect(expectedBalance(1_000, -300, 'liquid')).toBe(700);
    // Card spending (net −300) raises what is owed
    expect(expectedBalance(1_000, -300, 'debt')).toBe(1_300);
  });

  it('has nothing to expect for investments or without a starting balance', () => {
    expect(expectedBalance(1_000, -300, 'non_liquid')).toBeNull();
    expect(expectedBalance(null, -300, 'liquid')).toBeNull();
  });
});

describe('ledgerNetUntil', () => {
  const tx = (
    type: string,
    amount: string,
    day: number,
    from = 'bank',
    to: string | null = null
  ) => ({
    type,
    amount,
    transaction_date: new Date(2026, 11, day),
    account: { id: from },
    toAccount: to ? { id: to } : null,
  });

  it('nets from the account side and stops at the balance update', () => {
    const rows = [
      tx('income', '1000', 2),
      tx('expense', '200', 5),
      tx('transfer', '50', 6, 'cash', 'bank'),
      tx('transfer', '30', 7, 'bank', 'card'),
      tx('expense', '999', 12),
    ];
    expect(ledgerNetUntil(rows, 'bank', new Date(2026, 11, 10, 23, 33))).toBe(820);
  });
});
