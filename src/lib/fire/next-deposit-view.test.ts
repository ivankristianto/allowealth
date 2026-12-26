import { describe, expect, test } from 'bun:test';
import type { NextDepositResponse } from '@/lib/contracts/fire-analytics';
import { nextDepositNotes, targetGapRows } from './next-deposit-view';

function response(
  balances: string[],
  overrides: Partial<NextDepositResponse> = {}
): NextDepositResponse {
  const total = balances.reduce((sum, balance) => sum + Number(balance), 0);
  const targets = { stock: 35, bond: 40, mutual_fund: 15, gold: 10 };
  return {
    as_of: '2025-07-10',
    currency: 'IDR',
    target_mix: targets,
    deposit: '0',
    counted_total: String(total),
    classes: (['stock', 'bond', 'mutual_fund', 'gold'] as const).map((assetClass, index) => ({
      asset_class: assetClass,
      balance: balances[index]!,
      current_pct: total === 0 ? null : ((Number(balances[index]) / total) * 100).toFixed(2),
      target_pct: targets[assetClass],
      deposit_share: '0',
    })),
    stale_threshold_days: 30,
    stale_account_count: 0,
    missing_fx: [],
    ...overrides,
  };
}

describe('targetGapRows', () => {
  test('puts the distance to target in words', () => {
    const rows = targetGapRows(response(['2404', '4100', '1504', '1992']));
    expect(rows.map((row) => [row.current, row.gap])).toEqual([
      ['24%', '11 points below target'],
      ['41%', '1 point above target'],
      ['15%', 'On target'],
      ['19.9%', '9.9 points above target'],
    ]);
  });

  test('rounds the share once, from the balances', () => {
    expect(
      targetGapRows(response(['68000000', '113000000', '81000000', '0'])).map((row) => row.current)
    ).toEqual(['26%', '43.1%', '30.9%', '0%']);
  });

  test('claims no gap when nothing is counted', () => {
    expect(targetGapRows(response(['0', '0', '0', '0']))[0]).toMatchObject({
      current: '0%',
      gap: 'No balance yet',
    });
  });
});

describe('nextDepositNotes', () => {
  test('stays silent when every balance is fresh and converted', () => {
    expect(nextDepositNotes(response(['25', '25', '25', '25']))).toEqual([]);
  });

  test('counts old balances and accounts without a rate', () => {
    const data = response(['25', '25', '25', '25'], {
      stale_account_count: 2,
      missing_fx: [{ currency: 'USD', account_count: 1 }],
    });
    expect(nextDepositNotes(data)).toEqual([
      '2 balances are over 30 days old, so this may be off.',
      '1 account in USD has no exchange rate, so it is left out.',
    ]);
  });
});
