import { describe, expect, test } from 'bun:test';
import type { ScheduleMonthRange } from '@/lib/contracts/schedule';
import { buildPassiveCoverage, coverageRangeStart, parseCoverageView } from './passive-coverage';

const MONTHS = [
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
  '2027-01',
  '2027-02',
  '2027-03',
  '2027-04',
  '2027-05',
  '2027-06',
  '2027-07',
  '2027-08',
  '2027-09',
  '2027-10',
  '2027-11',
];

function range(
  income: number[],
  bills: number[],
  installments: number[] = MONTHS.map(() => 0)
): ScheduleMonthRange {
  return {
    currency: 'IDR',
    current_month: '2026-12',
    months: MONTHS,
    closed: MONTHS.map((month) => month < '2026-12'),
    income: {
      groups: [{ instrument_group: 'government_bond', months: income.map(String) }],
      totals: income.map(String),
    },
    expenses: { bills: bills.map(String), installments: installments.map(String) },
    has_holdings: true,
    future_fx: null,
    missing_fx: [],
  };
}

describe('buildPassiveCoverage', () => {
  // Three look-back months, then December 2026 to November 2027
  const income = [900, 900, 900, 400, 1500, 200, 1000, 1000, 300, 600, 1500, 300, 1000, 1200, 300];
  const bills = [0, 0, 500, ...Array(12).fill(600)];
  const loan = [0, 0, 0, 0, 2000, 2000, 400, 400, 400, 400, 0, 0, 0, 0, 0];

  test('totals only the current month and the eleven after it', () => {
    const coverage = buildPassiveCoverage(range(income, bills, loan), {
      view: 'all',
      averageMonthlySpending: '5000',
    });
    expect(coverage.summary).toEqual({
      income: '9300',
      bills: '7200',
      installments: '5600',
      expenses: '12800',
      gap: '-3500',
      coverage_pct: '72.6',
      first_covered_month: '2027-03',
      average_monthly_spending: '5000',
      spending_coverage_pct: '15.5',
    });
    expect(coverage.months.slice(0, 4).map((month) => month.phase)).toEqual([
      'look_back',
      'look_back',
      'look_back',
      'current',
    ]);
  });

  test('a running total starts at the current month and the look back has none', () => {
    const coverage = buildPassiveCoverage(range(income, bills, loan), {
      view: 'all',
      averageMonthlySpending: null,
    });
    expect(coverage.months.map((month) => month.running)).toEqual([
      null,
      null,
      null,
      '-200',
      '-1300',
      '-3700',
      '-3700',
      '-3700',
      '-4400',
      '-4800',
      '-3900',
      '-4200',
      '-3800',
      '-3200',
      '-3500',
    ]);
    expect(coverage.summary.spending_coverage_pct).toBeNull();
  });

  test('the bills view leaves installments out of expenses and coverage', () => {
    const coverage = buildPassiveCoverage(range(income, bills, loan), {
      view: 'bills',
      averageMonthlySpending: null,
    });
    expect(coverage.summary.expenses).toBe('7200');
    expect(coverage.summary.coverage_pct).toBe('129.1');
    expect(coverage.summary.first_covered_month).toBe('2027-01');
    expect(coverage.months[4]).toMatchObject({
      installments: '2000',
      expenses: '600',
      gap: '900',
      coverage_pct: '250',
    });
  });

  test('a month with nothing due has no coverage figure and is never the first covered', () => {
    const coverage = buildPassiveCoverage(
      range(
        income,
        MONTHS.map(() => 0)
      ),
      {
        view: 'all',
        averageMonthlySpending: null,
      }
    );
    expect(coverage.months[0]!.coverage_pct).toBeNull();
    expect(coverage.summary.coverage_pct).toBeNull();
    expect(coverage.summary.first_covered_month).toBeNull();
  });

  test('group totals cover the forward months only', () => {
    const coverage = buildPassiveCoverage(range(income, bills), {
      view: 'all',
      averageMonthlySpending: null,
    });
    expect(coverage.groups[0]!.total).toBe('9300');
  });
});

describe('rounding and look back', () => {
  test('a month a little short never reads as 100%', () => {
    const income = MONTHS.map(() => 996);
    const coverage = buildPassiveCoverage(
      range(
        income,
        MONTHS.map(() => 1000)
      ),
      {
        view: 'all',
        averageMonthlySpending: null,
      }
    );
    expect(coverage.months[3]).toMatchObject({ coverage_pct: '99', gap: '-4' });
    expect(coverage.summary.coverage_pct).toBe('99.6');
  });

  test('a past month is received only when the schedule has closed it', () => {
    const open = {
      ...range(
        MONTHS.map(() => 1),
        MONTHS.map(() => 1)
      ),
    };
    open.closed = MONTHS.map((month) => month < '2026-11');
    const coverage = buildPassiveCoverage(open, { view: 'all', averageMonthlySpending: null });
    expect(coverage.months.slice(0, 4).map((month) => [month.phase, month.received])).toEqual([
      ['look_back', true],
      ['look_back', true],
      ['look_back', false],
      ['current', false],
    ]);
  });
});

describe('coverage URL and window', () => {
  test('only "bills" picks the bills view', () => {
    expect(parseCoverageView('bills')).toBe('bills');
    expect(parseCoverageView('all')).toBe('all');
    expect(parseCoverageView(null)).toBe('all');
    expect(parseCoverageView('installments')).toBe('all');
  });

  test('the window starts three months before the current month', () => {
    expect(coverageRangeStart('2027-02')).toBe('2026-11');
  });
});
