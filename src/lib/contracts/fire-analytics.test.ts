import { describe, expect, test } from 'bun:test';
import { safeParse } from 'valibot';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/types/account';
import { ASSET_CLASS_BY_ACCOUNT_TYPE } from '@/lib/finance/asset-class';
import {
  ASSET_CLASSES,
  FIRE_SETTINGS_DEFAULTS,
  INVESTABLE_ASSET_CLASSES,
  fireSettingsSchema,
  updateFireSettingsSchema,
  fireSummaryRequestSchema,
  fxRateSchema,
  isoDateSchema,
  listExchangeRatesQuerySchema,
  monthSchema,
  monthlySummaryRequestSchema,
  netWorthBreakdownRequestSchema,
  upsertExchangeRatesRequestSchema,
} from './fire-analytics';

const accepts = (schema: Parameters<typeof safeParse>[0], input: unknown) =>
  safeParse(schema, input).success;

describe('shared value formats', () => {
  test('months are YYYY-MM', () => {
    expect(accepts(monthSchema, '2025-01')).toBe(true);
    expect(accepts(monthSchema, '2025-12')).toBe(true);
    for (const bad of ['2025-13', '2025-00', '2025-1', '25-01', '2025-01-01']) {
      expect(accepts(monthSchema, bad)).toBe(false);
    }
  });

  test('dates are real calendar days', () => {
    expect(accepts(isoDateSchema, '2024-02-29')).toBe(true);
    for (const bad of ['2025-02-29', '2025-13-01', '2025-1-1', '2025-01-01T00:00:00Z']) {
      expect(accepts(isoDateSchema, bad)).toBe(false);
    }
  });

  test('rates are positive decimal strings with up to 6 places', () => {
    for (const good of ['16250', '16250.5', '0.000062', '1']) {
      expect(accepts(fxRateSchema, good)).toBe(true);
    }
    for (const bad of ['0', '0.000000', '-1', '1.0000001', '1e4', '16,250', '', 16250]) {
      expect(accepts(fxRateSchema, bad)).toBe(false);
    }
  });
});

describe('exchange rate requests', () => {
  const rate = { base_currency: 'USD', quote_currency: 'IDR', month: '2025-01', rate: '16250' };

  test('POST accepts one or many rates', () => {
    expect(accepts(upsertExchangeRatesRequestSchema, { rates: [rate] })).toBe(true);
    expect(
      accepts(upsertExchangeRatesRequestSchema, { rates: [rate, { ...rate, month: '2025-02' }] })
    ).toBe(true);
  });

  test('POST rejects an empty list, an oversized list and a bad entry', () => {
    expect(accepts(upsertExchangeRatesRequestSchema, { rates: [] })).toBe(false);
    expect(accepts(upsertExchangeRatesRequestSchema, {})).toBe(false);
    expect(
      accepts(upsertExchangeRatesRequestSchema, { rates: Array.from({ length: 241 }, () => rate) })
    ).toBe(false);
    expect(
      accepts(upsertExchangeRatesRequestSchema, { rates: [{ ...rate, quote_currency: 'USD' }] })
    ).toBe(false);
    expect(
      accepts(upsertExchangeRatesRequestSchema, { rates: [{ ...rate, base_currency: 'XXX' }] })
    ).toBe(false);
  });

  test('GET filters are all optional and the month range must be ordered', () => {
    expect(accepts(listExchangeRatesQuerySchema, {})).toBe(true);
    expect(
      accepts(listExchangeRatesQuerySchema, { base_currency: 'USD', start_month: '2025-01' })
    ).toBe(true);
    expect(
      accepts(listExchangeRatesQuerySchema, { start_month: '2025-06', end_month: '2025-01' })
    ).toBe(false);
  });
});

describe('report requests', () => {
  test('get_fire_summary takes both dates or neither', () => {
    expect(accepts(fireSummaryRequestSchema, {})).toBe(true);
    expect(
      accepts(fireSummaryRequestSchema, { start_date: '2025-01-01', end_date: '2025-12-31' })
    ).toBe(true);
    expect(accepts(fireSummaryRequestSchema, { start_date: '2025-01-01' })).toBe(false);
    expect(accepts(fireSummaryRequestSchema, { end_date: '2025-01-01' })).toBe(false);
  });

  test('get_monthly_summary requires both dates', () => {
    expect(
      accepts(monthlySummaryRequestSchema, { start_date: '2025-01-01', end_date: '2025-01-31' })
    ).toBe(true);
    expect(accepts(monthlySummaryRequestSchema, {})).toBe(false);
    expect(accepts(monthlySummaryRequestSchema, { start_date: '2025-01-01' })).toBe(false);
  });

  test('ranges must be ordered and cover at most 120 months', () => {
    for (const schema of [fireSummaryRequestSchema, monthlySummaryRequestSchema]) {
      expect(accepts(schema, { start_date: '2025-02-01', end_date: '2025-01-31' })).toBe(false);
      expect(accepts(schema, { start_date: '2016-01-01', end_date: '2025-12-31' })).toBe(true);
      expect(accepts(schema, { start_date: '2015-12-31', end_date: '2025-12-31' })).toBe(false);
    }
  });

  test('get_net_worth_breakdown takes no arguments', () => {
    expect(accepts(netWorthBreakdownRequestSchema, {})).toBe(true);
  });
});

describe('FIRE settings', () => {
  test('the defaults are themselves valid settings', () => {
    expect(accepts(fireSettingsSchema, FIRE_SETTINGS_DEFAULTS)).toBe(true);
    expect(FIRE_SETTINGS_DEFAULTS).toMatchObject({
      default_real_return_pct: '4.5',
      primary_swr_pct: '4.0',
      conservative_swr_pct: '3.5',
      emergency_fund_months: 12,
    });
  });

  test('a target mix is whole percentages that add up to exactly 100', () => {
    const accepted = (gold: number) =>
      accepts(updateFireSettingsSchema, {
        target_mix: { stock: 40, bond: 30, mutual_fund: 20, gold },
      });
    expect(accepted(10)).toBe(true);
    expect(accepted(9)).toBe(false);
    expect(accepted(11)).toBe(false);
    for (const [stock, bond] of [
      [70.5, 29.5],
      [110, -10],
    ]) {
      expect(
        accepts(updateFireSettingsSchema, { target_mix: { stock, bond, mutual_fund: 0, gold: 0 } })
      ).toBe(false);
    }
  });
});

describe('asset classes', () => {
  test('every account type maps to an asset class or to debt', () => {
    const accountTypes = Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[];
    expect(Object.keys(ASSET_CLASS_BY_ACCOUNT_TYPE).sort()).toEqual([...accountTypes].sort());
    for (const type of accountTypes) {
      const assetClass = ASSET_CLASS_BY_ACCOUNT_TYPE[type];
      expect(assetClass === 'debt' || ASSET_CLASSES.includes(assetClass)).toBe(true);
    }
  });

  test('gold, insurance cash value and retirement are their own classes, not other', () => {
    expect(ASSET_CLASS_BY_ACCOUNT_TYPE.gold).toBe('gold');
    expect(ASSET_CLASS_BY_ACCOUNT_TYPE.insurance_cash_value).toBe('insurance_cash_value');
    expect(ASSET_CLASS_BY_ACCOUNT_TYPE.retirement).toBe('retirement');
  });

  test('a time deposit counts as cash-like savings, outside investable net worth', () => {
    expect(ASSET_CLASS_BY_ACCOUNT_TYPE.time_deposit).toBe('cash');
    expect(INVESTABLE_ASSET_CLASSES).not.toContain('cash');
  });

  test('investable net worth is bonds, mutual funds, stocks and gold', () => {
    expect([...INVESTABLE_ASSET_CLASSES].sort()).toEqual(['bond', 'gold', 'mutual_fund', 'stock']);
  });
});
