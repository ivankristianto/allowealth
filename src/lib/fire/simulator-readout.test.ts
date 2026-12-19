import { describe, expect, it } from 'bun:test';
import { projectPortfolio, type ProjectionInputs } from './projection';
import { buildSimulatorReadout, buildSimulatorRows, yearLabel } from './simulator-readout';

const inputs: ProjectionInputs = {
  asOf: '2026-06-15',
  birthYear: 1986,
  decimals: 0,
  startingPortfolio: '9000',
  excessCash: '0',
  annualSurplus: '100',
  annualBurn: '400',
  primarySwrPct: '4.0',
  conservativeSwrPct: '3.5',
  rolloffs: [],
  horizonYears: 4,
};
const options = {
  realReturnPct: '10',
  deployExcessCash: false,
  redirectRolloffs: false,
  annualTrim: '0',
};
const context = {
  currency: 'IDR' as const,
  decimals: 0 as const,
  targetMode: 'age' as const,
  multiples: { primary: '25', conservative: '28.6' },
};

describe('buildSimulatorReadout', () => {
  // 9000, 10000, 11100, 12310, 13641 against targets of 10000 and 11429
  const projection = projectPortfolio(inputs, options);

  it('describes the target year, the gap and when each target is covered', () => {
    expect(buildSimulatorReadout(context, projection, 2)).toEqual({
      targetLabel: 'Portfolio at age 42, in 2028',
      portfolio: 'Rp11.100',
      gap: 'Rp1.100 above the 25x target of Rp10.000',
      reachesPrimary: 'At age 41, in 2027',
      reachesConservative: 'At age 43, in 2029',
    });
  });

  it('says how far short the portfolio is', () => {
    expect(buildSimulatorReadout(context, projection, 0).gap).toBe(
      'Rp1.000 short of the 25x target of Rp10.000'
    );
  });

  it('says when a target is out of reach or already covered', () => {
    const poor = projectPortfolio({ ...inputs, startingPortfolio: '10' }, options);
    const rich = projectPortfolio({ ...inputs, startingPortfolio: '50000' }, options);

    expect(buildSimulatorReadout(context, poor, 1).reachesPrimary).toBe('Not by age 44');
    expect(buildSimulatorReadout(context, rich, 1).reachesConservative).toBe('Covered today');
  });

  it('uses calendar years without a birth year', () => {
    const byYear = projectPortfolio(
      { ...inputs, birthYear: null, startingPortfolio: '10' },
      options
    );
    const readout = buildSimulatorReadout({ ...context, targetMode: 'years' }, byYear, 3);

    expect(readout.targetLabel).toBe('Portfolio in 2029');
    expect(readout.reachesPrimary).toBe('Not by 2030');
    expect(yearLabel(byYear.years[1]!)).toBe('2027');
  });

  it('clamps a target past the projected years to the last one', () => {
    expect(buildSimulatorReadout(context, projection, 99).targetLabel).toBe(
      'Portfolio at age 44, in 2030'
    );
  });
});

describe('buildSimulatorRows', () => {
  it('formats one row per projected year', () => {
    const rows = buildSimulatorRows(context, projectPortfolio(inputs, options));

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
