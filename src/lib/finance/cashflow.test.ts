import { describe, expect, test } from 'bun:test';
import type { Currency } from '@/lib/constants/currency';
import { FIRE_SETTINGS_DEFAULTS } from '@/lib/contracts/fire-analytics';
import { computeFireKpis, summarizeCashflow, type CashflowTotal } from './cashflow';
import { IDENTITY_RATE, resolveMonthlyRate, type MonthlyRate } from './fx';

const USD_RATES: MonthlyRate[] = [
  { month: '2025-01', rate: '16000' },
  { month: '2025-02', rate: '16500' },
];

function rateFor(currency: Currency, month: string) {
  if (currency === 'IDR') return IDENTITY_RATE;
  if (currency === 'USD') return resolveMonthlyRate(USD_RATES, month);
  return null;
}

function row(
  partial: Partial<CashflowTotal> & Pick<CashflowTotal, 'type' | 'total'>
): CashflowTotal {
  return {
    month: '2025-01',
    currency: 'IDR',
    category_id: 'cat',
    category_name: 'Category',
    intent: 'consumption',
    income_source_type: 'other',
    ...partial,
  };
}

function summarize(rows: CashflowTotal[], months = ['2025-01']) {
  return summarizeCashflow({
    rows,
    months,
    reportCurrency: 'IDR',
    secondaryCurrency: 'USD',
    rateFor,
  });
}

describe('summarizeCashflow', () => {
  test('pass-through expenses stay in gross spend and leave net burn', () => {
    const summary = summarize([
      row({ type: 'income', total: '30000000', category_id: 'salary' }),
      row({ type: 'expense', total: '10000000', category_id: 'groceries' }),
      row({
        type: 'expense',
        total: '4000000',
        category_id: 'work-travel',
        intent: 'pass_through',
      }),
    ]);

    expect(summary.months[0]).toMatchObject({
      gross_expense: '14000000',
      pass_through: '4000000',
      forced_savings: '0',
      net_burn: '10000000',
    });
  });

  test('pass-through income (the reimbursement coming back) is not income', () => {
    const summary = summarize([
      row({ type: 'income', total: '30000000', category_id: 'salary' }),
      row({
        type: 'income',
        total: '4000000',
        category_id: 'reimbursement',
        intent: 'pass_through',
      }),
      row({ type: 'expense', total: '15000000', category_id: 'groceries' }),
    ]);

    expect(summary.months[0]?.income).toBe('30000000');
    expect(summary.months[0]?.savings_rate_pct).toBe('50.00');
  });

  test('the native totals leave out pass-through income too, so they add up to the headline', () => {
    const summary = summarize([
      row({ type: 'income', total: '30000000', category_id: 'salary' }),
      row({
        type: 'income',
        total: '4000000',
        category_id: 'reimbursement',
        intent: 'pass_through',
      }),
      row({ type: 'expense', total: '2500000', category_id: 'trip', intent: 'pass_through' }),
    ]);

    expect(summary.months[0]?.by_currency).toEqual([
      { currency: 'IDR', income: '30000000', gross_expense: '2500000' },
    ]);
    expect(summary.months[0]?.income).toBe('30000000');
  });

  test('forced savings are reclassified out of burn and count as saved', () => {
    const summary = summarize([
      row({ type: 'income', total: '20000000', category_id: 'salary' }),
      row({ type: 'expense', total: '8000000', category_id: 'groceries' }),
      row({
        type: 'expense',
        total: '2000000',
        category_id: 'pension-fund',
        intent: 'forced_savings',
      }),
    ]);

    expect(summary.months[0]).toMatchObject({
      gross_expense: '10000000',
      forced_savings: '2000000',
      net_burn: '8000000',
      // Without the reclassification this would read 50.00
      savings_rate_pct: '60.00',
    });
    expect(summary.totals.net_burn).toBe('8000000');
  });

  test('fixed obligations count toward burn and are tagged fixed', () => {
    const summary = summarize([
      row({
        type: 'expense',
        total: '6000000',
        category_id: 'mortgage',
        category_name: 'Mortgage',
        intent: 'fixed_obligation',
      }),
      row({
        type: 'expense',
        total: '2000000',
        category_id: 'dining',
        category_name: 'Dining',
      }),
    ]);

    expect(summary.months[0]?.net_burn).toBe('8000000');
    expect(summary.categories.map((category) => [category.name, category.tag])).toEqual([
      ['Mortgage', 'fixed'],
      ['Dining', 'flexible'],
    ]);
  });

  test('sums passive income across USD and IDR at each month rate', () => {
    const summary = summarize(
      [
        row({ type: 'income', total: '1500000', income_source_type: 'passive' }),
        row({
          type: 'income',
          total: '100.50',
          currency: 'USD',
          income_source_type: 'passive',
        }),
        row({
          month: '2025-02',
          type: 'income',
          total: '200',
          currency: 'USD',
          income_source_type: 'passive',
        }),
        row({ type: 'income', total: '20000000', income_source_type: 'active' }),
      ],
      ['2025-01', '2025-02']
    );

    // 1,500,000 + 100.50 * 16,000 = 3,108,000; 200 * 16,500 = 3,300,000
    expect(summary.months[0]?.passive_income).toBe('3108000');
    expect(summary.months[1]?.passive_income).toBe('3300000');
    expect(summary.totals.passive_income).toBe('6408000');
    expect(summary.months[0]?.income).toBe('23108000');
  });

  test('reports the rate and its source used for each month', () => {
    const summary = summarize([], ['2025-01', '2025-02', '2025-03']);
    expect(summary.months.map((month) => [month.fx_rate, month.fx_rate_source])).toEqual([
      ['16000', 'spot'],
      ['16500', 'spot'],
      ['16500', 'previous_month'],
    ]);
  });

  describe('months the averages divide by', () => {
    const YEAR = [
      '2025-01',
      '2025-02',
      '2025-03',
      '2025-04',
      '2025-05',
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
    ];
    const rent = (month: string) =>
      row({ type: 'expense', total: '6000000', category_id: 'rent', month });
    const kpis = (summary: ReturnType<typeof summarize>) =>
      computeFireKpis({
        totals: summary.totals,
        monthCount: summary.months_averaged,
        currency: 'IDR',
        netWorth: '0',
        investable: '0',
        liquidCash: '36000000',
        settings: {
          ...FIRE_SETTINGS_DEFAULTS,
          classification_reviewed: [],
          emergency_fund_months: 6,
        },
      });

    test('a range with records in every month divides by all of them', () => {
      const summary = summarize(YEAR.map(rent), YEAR);

      expect(summary).toMatchObject({ months_averaged: 12, first_active_month: '2025-01' });
      expect(summary.categories[0]?.monthly_average).toBe('6000000');
      expect(kpis(summary)).toMatchObject({
        true_monthly_burn: '6000000',
        liquid_runway_months: '6.0',
      });
    });

    test('records that start partway through count from their first month', () => {
      // Nine empty months, then three of 6,000,000: the burn is 6,000,000, not 1,500,000
      const summary = summarize(YEAR.slice(9).map(rent), YEAR);

      expect(summary).toMatchObject({ months_averaged: 3, first_active_month: '2025-10' });
      expect(summary.categories[0]?.monthly_average).toBe('6000000');
      expect(kpis(summary)).toMatchObject({
        true_monthly_burn: '6000000',
        annualized_burn: '72000000',
        liquid_runway_months: '6.0',
        fire_number_primary: '1800000000',
      });
    });

    test('a quiet month after the first record still counts', () => {
      // October and December have rent, November has nothing: 12,000,000 over three months
      const summary = summarize([rent('2025-10'), rent('2025-12')], YEAR);

      expect(summary).toMatchObject({ months_averaged: 3, first_active_month: '2025-10' });
      expect(kpis(summary).true_monthly_burn).toBe('4000000');
    });

    test('income alone starts the count, and so does a pass-through row', () => {
      const salary = row({ type: 'income', total: '9000000', month: '2025-08' });
      const refund = row({
        type: 'income',
        total: '1',
        month: '2025-06',
        intent: 'pass_through',
      });

      expect(summarize([salary, rent('2025-12')], YEAR).months_averaged).toBe(5);
      expect(summarize([refund, rent('2025-12')], YEAR).months_averaged).toBe(7);
    });

    test('an empty range divides by nothing and reports no burn', () => {
      const summary = summarize([], YEAR);

      expect(summary).toMatchObject({ months_averaged: 0, first_active_month: null });
      expect(kpis(summary)).toMatchObject({
        true_monthly_burn: '0',
        liquid_runway_months: null,
        true_savings_rate_pct: null,
      });
    });

    test('a record outside the range does not start the count', () => {
      const summary = summarize([rent('2024-12'), rent('2025-11')], YEAR);

      expect(summary).toMatchObject({ months_averaged: 2, first_active_month: '2025-11' });
    });
  });

  test('keeps native totals per currency next to the converted figures', () => {
    const summary = summarize([
      row({ type: 'expense', total: '500000' }),
      row({ type: 'expense', total: '12.34', currency: 'USD' }),
      row({ type: 'income', total: '1000', currency: 'USD' }),
    ]);

    expect(summary.months[0]?.by_currency).toEqual([
      { currency: 'IDR', income: '0', gross_expense: '500000' },
      { currency: 'USD', income: '1000', gross_expense: '12.34' },
    ]);
    // 500,000 + 12.34 * 16,000
    expect(summary.months[0]?.gross_expense).toBe('697440');
  });

  test('leaves out a currency with no rate and names it', () => {
    const summary = summarize([
      row({ type: 'expense', total: '500000' }),
      row({ type: 'expense', total: '100', currency: 'SGD' }),
    ]);

    expect(summary.months[0]?.gross_expense).toBe('500000');
    expect(summary.missing_fx).toEqual(['SGD']);
  });

  test('returns a zero row for a month with no activity and a null savings rate', () => {
    const summary = summarize([], ['2025-01']);
    expect(summary.months[0]).toMatchObject({
      income: '0',
      gross_expense: '0',
      net_burn: '0',
      savings_rate_pct: null,
      by_currency: [],
    });
  });

  test('a month that spends more than it earns has a negative savings rate', () => {
    const summary = summarize([
      row({ type: 'income', total: '10000000' }),
      row({ type: 'expense', total: '12500000' }),
    ]);
    expect(summary.months[0]?.savings_rate_pct).toBe('-25.00');
  });

  test('rounded monthly rows add up to the totals', () => {
    const summary = summarize(
      [
        row({ type: 'expense', total: '0.01', currency: 'USD' }),
        row({ month: '2025-02', type: 'expense', total: '0.01', currency: 'USD' }),
        row({ month: '2025-02', type: 'expense', total: '0.03', currency: 'USD' }),
      ],
      ['2025-01', '2025-02']
    );

    // 160 and 660 rupiah
    expect(summary.months.map((month) => month.gross_expense)).toEqual(['160', '660']);
    expect(summary.totals.gross_expense).toBe('820');
  });

  test('uncategorized expenses count as consumption', () => {
    const summary = summarize([
      row({
        type: 'expense',
        total: '750000',
        category_id: null,
        category_name: null,
        intent: null,
      }),
    ]);

    expect(summary.months[0]?.net_burn).toBe('750000');
    expect(summary.categories[0]).toMatchObject({
      category_id: null,
      name: 'Uncategorized',
      tag: 'flexible',
      pct_of_gross_expense: '100.00',
    });
  });

  test('ranks categories by converted spend and averages over the months in range', () => {
    const summary = summarize(
      [
        row({ type: 'expense', total: '3000000', category_id: 'a', category_name: 'Groceries' }),
        row({
          month: '2025-02',
          type: 'expense',
          total: '500',
          currency: 'USD',
          category_id: 'b',
          category_name: 'Software',
        }),
      ],
      ['2025-01', '2025-02']
    );

    expect(summary.categories.map((category) => category.name)).toEqual(['Software', 'Groceries']);
    expect(summary.categories[0]).toMatchObject({
      total: '8250000',
      monthly_average: '4125000',
      pct_of_gross_expense: '73.33',
    });
  });
});

describe('computeFireKpis', () => {
  const totals = {
    income: '360000000',
    passive_income: '12000000',
    gross_expense: '250000000',
    pass_through: '6000000',
    forced_savings: '4000000',
    net_burn: '240000000',
    savings_rate_pct: '33.33',
  };

  function kpis(overrides: Partial<Parameters<typeof computeFireKpis>[0]> = {}) {
    return computeFireKpis({
      totals,
      monthCount: 12,
      currency: 'IDR',
      netWorth: '5000000000',
      investable: '3000000000',
      liquidCash: '400000000',
      settings: { ...FIRE_SETTINGS_DEFAULTS, classification_reviewed: [] },
      ...overrides,
    });
  }

  test('derives burn, surplus, runway and emergency fund from the range totals', () => {
    expect(kpis()).toMatchObject({
      true_savings_rate_pct: '33.33',
      true_monthly_burn: '20000000',
      annualized_burn: '240000000',
      annual_surplus: '120000000',
      investable_contribution: '116000000',
      liquid_runway_months: '20.0',
      emergency_fund_target: '240000000',
      excess_cash_above_ef: '160000000',
      passive_income_total: '12000000',
      passive_coverage_pct: '5.00',
    });
  });

  test('FIRE numbers are 25x and 28.6x annual burn at the default withdrawal rates', () => {
    const result = kpis();
    expect(result.fire_number_primary).toBe('6000000000');
    // 240,000,000 / 3.5%
    expect(result.fire_number_conservative).toBe('6857142857');
  });

  test('the investable contribution is rounded once, from unrounded figures', () => {
    // Over 5 months: surplus 42 * 12 / 5 = 100.8, forced savings 1 * 12 / 5 = 2.4, so 98.4.
    // Starting from the surplus as shown, 101 - 2.4 = 98.6, would give 99
    const result = kpis({
      monthCount: 5,
      totals: { ...totals, income: '42', net_burn: '0', forced_savings: '1' },
    });
    expect(result.annual_surplus).toBe('101');
    expect(result.investable_contribution).toBe('98');
  });

  test('excess cash never goes below zero', () => {
    expect(kpis({ liquidCash: '100000000' }).excess_cash_above_ef).toBe('0');
  });

  test('zero burn gives null runway and coverage instead of dividing by zero', () => {
    const result = kpis({ totals: { ...totals, net_burn: '0' } });
    expect(result.liquid_runway_months).toBeNull();
    expect(result.passive_coverage_pct).toBeNull();
    expect(result.true_monthly_burn).toBe('0');
  });

  test('USD workspaces keep cents', () => {
    const result = kpis({
      currency: 'USD',
      totals: { ...totals, income: '10000.00', net_burn: '7000.01', passive_income: '100.10' },
      monthCount: 3,
      liquidCash: '5000.00',
    });
    expect(result.true_monthly_burn).toBe('2333.34');
    expect(result.passive_income_total).toBe('100.10');
  });
});
