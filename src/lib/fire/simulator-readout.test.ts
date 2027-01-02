import { describe, expect, it } from 'bun:test';
import type { FireProjectionResponse, FireProjectionYear } from '@/lib/contracts/fire-analytics';
import {
  buildSimulatorReadout,
  buildSimulatorRows,
  targetValueText,
  targetYearIndex,
} from './simulator-readout';

const year = (
  index: number,
  portfolio: string,
  age: number | null = 40 + index
): FireProjectionYear => ({
  index,
  year: 2026 + index,
  age,
  contribution: index === 0 ? '0' : '100',
  portfolio,
  target_primary: '10000',
  target_conservative: '11429',
  gap_to_primary: String(Number(portfolio) - 10000),
});

function projection(overrides: Partial<FireProjectionResponse> = {}): FireProjectionResponse {
  return {
    range: { start_date: '2025-07-01', end_date: '2026-06-30', months: 12 },
    as_of: '2026-07-10',
    currency: 'IDR',
    options: {
      real_return_pct: '10',
      deploy_excess_cash: false,
      redirect_rolloffs: false,
      annual_trim: '0',
    },
    starting_portfolio: '9000',
    target_multiples: { primary: '25', conservative: '28.6' },
    years: [
      year(0, '9000'),
      year(1, '10000'),
      year(2, '11100'),
      year(3, '12310'),
      year(4, '13641'),
    ],
    reaches_primary_index: 1,
    reaches_conservative_index: 3,
    comparison: {
      stop_work_index: 4,
      part_time_income: '10',
      withdrawal: 'primary',
      keep_saving: { index: 1, needed: '10000' },
      stop_saving: { index: 1, needed: '10000', portfolio: ['10000'] },
      part_time: { index: 0, needed: '7000', portfolio: ['9000'] },
    },
    ...overrides,
  };
}

describe('buildSimulatorReadout', () => {
  it('describes the target year, the gap and when each target is covered', () => {
    expect(buildSimulatorReadout(projection(), 2)).toEqual({
      targetLabel: 'Portfolio at age 42, in 2028',
      portfolio: 'Rp11.100',
      gap: 'Rp1.100 above the 25x target of Rp10.000',
      reachesPrimary: 'At age 41, in 2027',
      reachesConservative: 'At age 43, in 2029',
    });
  });

  it('says how far short the portfolio is', () => {
    expect(buildSimulatorReadout(projection(), 0).gap).toBe(
      'Rp1.000 short of the 25x target of Rp10.000'
    );
  });

  it('says when a target is out of reach or already covered', () => {
    const outOfReach = projection({ reaches_primary_index: null, reaches_conservative_index: 0 });

    expect(buildSimulatorReadout(outOfReach, 1).reachesPrimary).toBe('Not by age 44');
    expect(buildSimulatorReadout(outOfReach, 1).reachesConservative).toBe('Covered today');
  });

  it('uses calendar years without a birth year', () => {
    const byYear = projection({
      years: [year(0, '10', null), year(1, '111', null), year(2, '222', null)],
      reaches_primary_index: null,
    });
    const readout = buildSimulatorReadout(byYear, 2);

    expect(readout.targetLabel).toBe('Portfolio in 2028');
    expect(readout.reachesPrimary).toBe('Not by 2028');
  });

  it('clamps a target past the projected years to the last one', () => {
    expect(buildSimulatorReadout(projection(), 99).targetLabel).toBe(
      'Portfolio at age 44, in 2030'
    );
  });

  it('formats cents for a two-decimal currency', () => {
    const cents = projection({
      currency: 'USD',
      years: [{ ...year(0, '1045.06'), target_primary: '2500.00', gap_to_primary: '-1454.94' }],
    });

    expect(buildSimulatorReadout(cents, 0)).toMatchObject({
      portfolio: '$1,045.06',
      gap: '$1,454.94 short of the 25x target of $2,500',
    });
  });
});

describe('buildSimulatorRows', () => {
  it('formats one row per projected year', () => {
    const rows = buildSimulatorRows(projection());

    expect(rows).toHaveLength(5);
    expect(rows[1]).toEqual({
      when: '41 (2027)',
      contribution: 'Rp100',
      portfolio: 'Rp10.000',
      targetPrimary: 'Rp10.000',
      targetConservative: 'Rp11.429',
    });
  });
});

describe('target slider', () => {
  it('turns an age into years from today, and leaves a year count as it is', () => {
    expect(targetYearIndex(projection(), 'age', 43)).toBe(3);
    expect(targetYearIndex(projection(), 'years', 2)).toBe(2);
  });

  it('stays inside the projected years', () => {
    expect(targetYearIndex(projection(), 'age', 30)).toBe(0);
    expect(targetYearIndex(projection(), 'years', 50)).toBe(4);
  });

  it('names the slider value', () => {
    expect(targetValueText('age', 52)).toBe('Age 52');
    expect(targetValueText('years', 1)).toBe('1 year');
    expect(targetValueText('years', 12)).toBe('12 years');
  });
});
