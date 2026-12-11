import { describe, expect, it } from 'bun:test';
import { accountSummaryItems } from './account-summary';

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
