import { describe, expect, it } from 'bun:test';
import type { FireSummaryResponse } from '@/lib/contracts/fire-analytics';
import {
  averagingNote,
  buildFireKpis,
  buildFireProjection,
  buildFireSimulator,
  dayLabel,
  fxSourceNote,
  groupFireCategories,
  hasCashflow,
  monthLabel,
} from './report-view';

function summary(overrides: Partial<FireSummaryResponse> = {}): FireSummaryResponse {
  return {
    range: { start_date: '2026-01-01', end_date: '2026-06-30', months: 6 },
    as_of: '2026-07-10',
    currency: 'IDR',
    secondary_currency: 'USD',
    settings: {
      birth_year: 1986,
      target_fire_age: 50,
      default_real_return_pct: '4.5',
      primary_swr_pct: '4.0',
      conservative_swr_pct: '3.5',
      emergency_fund_months: 6,
      default_fx_rate: null,
      target_mix: null,
      classification_reviewed: [],
    },
    fx_rates: [
      {
        base_currency: 'USD',
        quote_currency: 'IDR',
        rate: '16250',
        source: 'spot',
        source_month: '2026-07',
      },
    ],
    kpis: {
      true_savings_rate_pct: '32.50',
      true_monthly_burn: '20000000',
      annualized_burn: '240000000',
      annual_surplus: '115000000',
      investable_contribution: '115000000',
      net_worth_spot: '1500000000',
      invested_plus_gold: '900000000',
      liquid_cash: '200000000',
      liquid_runway_months: '10.0',
      emergency_fund_target: '120000000',
      excess_cash_above_ef: '80000000',
      passive_income_total: '12000000',
      passive_coverage_pct: '10.00',
      fire_number_primary: '6000000000',
      fire_number_conservative: '6857142857',
    },
    months_averaged: 6,
    first_active_month: '2026-01',
    monthly: [],
    categories: [],
    allocation: { total_assets: '0', by_asset_class: [], by_currency: [] },
    investment_performance: [],
    installment_rolloffs: [],
    installment_totals: {
      in_burn: { count: 0, monthly_amount: '0', freed_annual_burn: '0', unconverted: 0 },
      outside_burn: { count: 0, monthly_amount: '0', unconverted: 0 },
    },
    missing_fx: [],
    ...overrides,
  };
}

const withKpis = (kpis: Partial<FireSummaryResponse['kpis']>) =>
  summary({ kpis: { ...summary().kpis, ...kpis } });
const withSettings = (settings: Partial<FireSummaryResponse['settings']>) =>
  summary({ settings: { ...summary().settings, ...settings } });

describe('buildFireKpis', () => {
  it('formats the five headline figures', () => {
    const kpis = buildFireKpis(summary());

    expect(kpis.map((kpi) => [kpi.key, kpi.value, kpi.hint])).toEqual([
      ['savings-rate', '32.5%', 'Forced savings count as saved'],
      ['monthly-burn', 'Rp20.000.000', 'Rp240.000.000 a year'],
      ['net-worth', 'Rp1.500.000.000', 'USD at 16.250'],
      ['runway', '10.0 months', 'Rp80.000.000 above the 6-month fund'],
      ['passive-coverage', '10.0%', 'Rp12.000.000 passive income'],
    ]);
  });

  it('says how many months the burn is averaged over, and from when if the range starts earlier', () => {
    const burn = (changes: Partial<FireSummaryResponse>) =>
      buildFireKpis(summary(changes)).find((kpi) => kpi.key === 'monthly-burn')?.note;

    expect(burn({})).toBe('Average of 6 months');
    expect(burn({ months_averaged: 4, first_active_month: '2026-03' })).toBe(
      'Average of 4 months, from March 2026'
    );
    expect(burn({ months_averaged: 1, first_active_month: '2026-06' })).toBe(
      'Average of 1 month, from June 2026'
    );
    expect(burn({ months_averaged: 0, first_active_month: null })).toBe('No records in this range');
    expect(averagingNote(summary())).toBe('Average of 6 months');
  });

  it('says why a figure is missing instead of showing zero', () => {
    const kpis = buildFireKpis(
      withKpis({
        true_savings_rate_pct: null,
        liquid_runway_months: null,
        passive_coverage_pct: null,
      })
    );
    const byKey = Object.fromEntries(kpis.map((kpi) => [kpi.key, kpi]));

    expect(byKey['savings-rate']).toMatchObject({ value: null, hint: 'No income in this range' });
    expect(byKey['runway']).toMatchObject({ value: null, hint: 'No burn in this range' });
    expect(byKey['passive-coverage']).toMatchObject({ value: null });
  });

  it('marks a negative savings rate and a cash shortfall', () => {
    const kpis = buildFireKpis(
      withKpis({ true_savings_rate_pct: '-12.00', excess_cash_above_ef: '0' })
    );

    expect(kpis[0]).toMatchObject({ tone: 'danger', hint: 'Burn was higher than income' });
    expect(kpis[3]?.hint).toBe('Under the 6-month emergency fund');
  });

  it('names the invested amount when the workspace holds one currency', () => {
    const [, , netWorth] = buildFireKpis(summary({ fx_rates: [], secondary_currency: null }));

    expect(netWorth?.hint).toBe('Rp900.000.000 invested');
  });
});

describe('buildFireSimulator', () => {
  it('starts from the investable portfolio, the surplus and the plan settings', () => {
    const model = buildFireSimulator(summary());

    expect(model).toMatchObject({
      available: true,
      targetMode: 'age',
      target: { min: 45, max: 60, value: 50 },
      ageNote: null,
      canDeployExcess: true,
      canRedirect: false,
      multiples: { primary: '25', conservative: '28.6' },
      options: { realReturnPct: '4.5', deployExcessCash: false, annualTrim: '0' },
    });
    expect(model.inputs).toMatchObject({
      asOf: '2026-07-10',
      birthYear: 1986,
      decimals: 0,
      startingPortfolio: '900000000',
      excessCash: '80000000',
      annualContribution: '115000000',
      annualBurn: '240000000',
      horizonYears: 20,
    });
  });

  it('takes the yearly contribution from the service, forced savings already left out', () => {
    const base = summary();
    const pension = summary({ kpis: { ...base.kpis, investable_contribution: '103000000' } });

    expect(buildFireSimulator(pension).inputs.annualContribution).toBe('103000000');
    expect(buildFireSimulator(base).inputs.annualContribution).toBe('115000000');

    const options = buildFireSimulator(pension).options;
    const withPension = buildFireProjection(pension, options).years[1]!;
    const without = buildFireProjection(summary(), options).years[1]!;
    expect(withPension.contribution).toBe('103000000');
    expect(BigInt(without.portfolio) - BigInt(withPension.portfolio)).toBe(12000000n);
  });

  it('counts years when no birth year is set', () => {
    const model = buildFireSimulator(withSettings({ birth_year: null, target_fire_age: null }));

    expect(model).toMatchObject({
      targetMode: 'years',
      target: { min: 1, max: 25, value: 15 },
      ageNote: 'no_birth_year',
    });
  });

  it('keeps the target age ahead of the current age and inside the slider', () => {
    const fiftyTwo = buildFireSimulator(withSettings({ birth_year: 1974 }));
    const sixtyFive = buildFireSimulator(withSettings({ birth_year: 1961 }));

    expect(fiftyTwo.target).toEqual({ min: 53, max: 60, value: 53 });
    expect(sixtyFive).toMatchObject({ targetMode: 'years', ageNote: 'past_range' });
    expect(buildFireSimulator(withSettings({ target_fire_age: 70 })).target.value).toBe(60);
  });

  it('clamps the default return into the slider range', () => {
    expect(
      buildFireSimulator(withSettings({ default_real_return_pct: '12' })).options
    ).toMatchObject({
      realReturnPct: '8.0',
    });
    expect(
      buildFireSimulator(withSettings({ default_real_return_pct: '2.5' })).options
    ).toMatchObject({
      realReturnPct: '4.0',
    });
  });

  it('passes on only the installments that are part of burn and could be converted', () => {
    const rolloff = {
      template_id: 't1',
      name: 'Laptop',
      installment_label: null,
      category_id: 'c1',
      category_name: 'Gadgets',
      currency: 'IDR' as const,
      amount: '1500000',
      frequency: 'monthly' as const,
      interval_count: 1,
      total_occurrences: 12,
      completed_occurrences: 4,
      skipped_occurrences: 0,
      remaining_occurrences: 8,
      end_date: '2027-03-15',
      monthly_amount: '1500000',
      freed_annual_burn: '18000000',
      counts_toward_burn: true,
    };
    const model = buildFireSimulator(
      summary({
        installment_rolloffs: [
          rolloff,
          { ...rolloff, template_id: 't2', counts_toward_burn: false },
          { ...rolloff, template_id: 't3', monthly_amount: null, freed_annual_burn: null },
        ],
      })
    );

    expect(model.canRedirect).toBe(true);
    expect(model.inputs.rolloffs).toEqual([{ endMonth: '2027-03', monthlyAmount: '1500000' }]);
  });

  it('is unavailable without burn, and uses cents for a two-decimal currency', () => {
    expect(buildFireSimulator(withKpis({ annualized_burn: '0' })).available).toBe(false);
    expect(buildFireSimulator(summary({ currency: 'USD' })).inputs.decimals).toBe(2);
  });
});

describe('buildFireProjection', () => {
  const options = {
    realReturnPct: '5',
    deployExcessCash: false,
    redirectRolloffs: false,
    annualTrim: '0',
  };

  it('projects from the summary and reports rows in the contract shape', () => {
    const projection = buildFireProjection(summary(), options);

    expect(projection).toMatchObject({
      as_of: '2026-07-10',
      currency: 'IDR',
      starting_portfolio: '900000000',
      target_multiples: { primary: '25', conservative: '28.6' },
      options: { real_return_pct: '5', deploy_excess_cash: false, annual_trim: '0' },
    });
    expect(projection.years).toHaveLength(21);
    expect(projection.years[0]).toEqual({
      index: 0,
      year: 2026,
      age: 40,
      contribution: '0',
      portfolio: '900000000',
      target_primary: '6000000000',
      target_conservative: '6857142857',
      gap_to_primary: '-5100000000',
    });
    // 900,000,000 * 1.05 + 115,000,000
    expect(projection.years[1]).toMatchObject({
      portfolio: '1060000000',
      contribution: '115000000',
    });
  });

  it('applies the controls', () => {
    const projection = buildFireProjection(summary(), {
      ...options,
      deployExcessCash: true,
      annualTrim: '40000000',
    });

    expect(projection.years[0]).toMatchObject({
      portfolio: '980000000',
      target_primary: '5000000000',
    });
    expect(projection.years[1]?.contribution).toBe('155000000');
  });

  it('points at the first year that covers each target', () => {
    const rich = buildFireProjection(withKpis({ invested_plus_gold: '6500000000' }), options);

    expect(rich.reaches_primary_index).toBe(0);
    expect(rich.reaches_conservative_index).toBe(1);
    // Year 19 is about 5.79 billion and year 20 about 6.19 billion, against 6 billion
    expect(buildFireProjection(summary(), options).reaches_primary_index).toBe(20);
  });
});

describe('groupFireCategories', () => {
  const category = (
    name: string,
    tag: 'fixed' | 'flexible' | 'pass_through' | 'forced_savings',
    total: string,
    average = total
  ) => ({
    category_id: name,
    name,
    intent: 'consumption' as const,
    tag,
    total,
    monthly_average: average,
    pct_of_gross_expense: '10.00',
  });
  const grouped = (
    categories: ReturnType<typeof category>[],
    monthlyBurn: string,
    monthsAveraged = 1
  ) => {
    const base = summary();
    return groupFireCategories({
      categories,
      currency: 'IDR',
      months_averaged: monthsAveraged,
      kpis: { ...base.kpis, true_monthly_burn: monthlyBurn },
    });
  };

  it('splits fixed from flexible and keeps pass-through outside burn', () => {
    const groups = grouped(
      [
        category('Rent', 'fixed', '4000000'),
        category('Groceries', 'flexible', '2000000'),
        category('Dining', 'flexible', '1000000'),
        category('Work travel', 'pass_through', '8000000'),
        category('Pension', 'forced_savings', '500000'),
      ],
      '7000000'
    );

    expect(groups.fixed.map((row) => row.name)).toEqual(['Rent']);
    expect(groups.flexible.map((row) => row.name)).toEqual(['Groceries', 'Dining']);
    expect(groups.outsideBurn.map((row) => row.name)).toEqual(['Work travel', 'Pension']);
    expect(groups.subtotals).toEqual({ fixed: '4000000', flexible: '3000000' });
  });

  it('rounds a group once, so its total does not drift from the burn figure', () => {
    // Three categories of 100 over 11 months: each averages 9.09 and shows 9, but the group is 27
    const flexible = ['A', 'B', 'C'].map((name) => category(name, 'flexible', '100', '9'));
    expect(grouped(flexible, '27', 11).subtotals).toEqual({ fixed: '0', flexible: '27' });
  });

  it('makes fixed plus flexible equal the monthly burn exactly', () => {
    // 4 / 3 and 4 / 3 round to 1 and 1, one short of the burn of 8 / 3 = 2.67 shown as 3
    const groups = grouped(
      [category('Rent', 'fixed', '4', '1'), category('Food', 'flexible', '4', '1')],
      '3',
      3
    );
    expect(groups.subtotals).toEqual({ fixed: '2', flexible: '1' });
  });

  it('leaves a gap wider than rounding in view', () => {
    const groups = grouped([category('Rent', 'fixed', '4000000')], '9000000');
    expect(groups.subtotals).toEqual({ fixed: '4000000', flexible: '0' });
  });

  it('scales bars to the largest burn category, and to the largest of all when shown together', () => {
    const groups = grouped(
      [category('Rent', 'fixed', '4000000'), category('Work travel', 'pass_through', '8000000')],
      '4000000'
    );

    expect(groups.fixed[0]).toMatchObject({ share: 100, shareAll: 50 });
    expect(groups.outsideBurn[0]).toMatchObject({ share: 100, shareAll: 100 });
  });

  it('handles a range with no spending', () => {
    expect(grouped([], '0', 0)).toEqual({
      fixed: [],
      flexible: [],
      outsideBurn: [],
      subtotals: { fixed: '0', flexible: '0' },
    });
  });
});

describe('report labels', () => {
  const month = (income: string, expense: string) =>
    ({ income, gross_expense: expense }) as FireSummaryResponse['monthly'][number];

  it('detects a range without income or spending', () => {
    expect(hasCashflow({ monthly: [month('0', '0'), month('0.00', '0')] })).toBe(false);
    expect(hasCashflow({ monthly: [month('0', '0'), month('0', '150000')] })).toBe(true);
    expect(hasCashflow({ monthly: [] })).toBe(false);
  });

  it('labels months and days the way the rest of the app does', () => {
    expect(monthLabel('2026-03')).toBe('March 2026');
    expect(monthLabel('2026-03', true)).toBe('Mar 2026');
    expect(dayLabel('2026-05-18')).toBe('May 18, 2026');
  });

  it('explains a rate that is not the month’s own', () => {
    expect(fxSourceNote('spot')).toBeNull();
    expect(fxSourceNote(null)).toBeNull();
    expect(fxSourceNote('previous_month')).toBe('earlier month');
    expect(fxSourceNote('default')).toBe('default rate');
  });
});
