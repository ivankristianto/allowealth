import { describe, expect, it } from 'bun:test';
import {
  projectionHorizon,
  projectPortfolio,
  targetMultiple,
  yearAtAge,
  type ProjectionInputs,
  type ProjectionOptions,
} from './fire-projection';

const inputs: ProjectionInputs = {
  asOf: '2026-06-15',
  birthYear: 1986,
  decimals: 0,
  startingPortfolio: '1000',
  excessCash: '500',
  annualContribution: '100',
  annualBurn: '400',
  primarySwrPct: '4.0',
  conservativeSwrPct: '3.5',
  rolloffs: [],
  horizonYears: 3,
};

const options: ProjectionOptions = {
  realReturnPct: '10',
  deployExcessCash: false,
  redirectRolloffs: false,
  annualTrim: '0',
};

const portfolios = (overrides: Partial<ProjectionOptions> = {}, input = inputs) =>
  projectPortfolio(input, { ...options, ...overrides }).years.map((year) => year.portfolio);

describe('projectPortfolio', () => {
  it('compounds the balance, then adds the year of savings', () => {
    const { years } = projectPortfolio(inputs, options);

    expect(years.map((year) => year.portfolio)).toEqual(['1000', '1200', '1420', '1662']);
    expect(years.map((year) => year.contribution)).toEqual(['0', '100', '100', '100']);
    expect(years.map((year) => year.year)).toEqual([2026, 2027, 2028, 2029]);
    expect(years.map((year) => year.age)).toEqual([40, 41, 42, 43]);
  });

  it('sizes the targets from yearly burn and the two withdrawal rates', () => {
    const [today] = projectPortfolio(inputs, options).years;

    expect(today?.targetPrimary).toBe('10000');
    expect(today?.targetConservative).toBe('11429');
  });

  it('adds excess cash to the starting balance only when asked', () => {
    expect(portfolios({ deployExcessCash: true })).toEqual(['1500', '1750', '2025', '2328']);
  });

  it('moves a trim from burn to savings', () => {
    const { years } = projectPortfolio(inputs, { ...options, annualTrim: '40' });

    expect(years.map((year) => year.portfolio)).toEqual(['1000', '1240', '1504', '1794']);
    expect(years[0]?.targetPrimary).toBe('9000');
  });

  it('clamps a trim to the burn it can cut', () => {
    const { years } = projectPortfolio(inputs, { ...options, annualTrim: '999999' });

    expect(years[1]?.contribution).toBe('500');
    expect(years[1]?.targetPrimary).toBe('0');
    expect(portfolios({ annualTrim: '-50' })).toEqual(portfolios());
  });

  it('redirects an installment from the month after its last payment', () => {
    // Last payment December 2026: 6 freed months in year 1 (Jan to Jun 2027), 12 after that
    const withRolloff = { ...inputs, rolloffs: [{ endMonth: '2026-12', monthlyAmount: '10' }] };
    const { years } = projectPortfolio(withRolloff, { ...options, redirectRolloffs: true });

    expect(years.map((year) => year.contribution)).toEqual(['0', '160', '220', '220']);
    expect(years.map((year) => year.portfolio)).toEqual(['1000', '1260', '1606', '1987']);
    expect(years.map((year) => year.targetPrimary)).toEqual(['10000', '7000', '7000', '7000']);
  });

  it('leaves the freed cash out when the redirect is off', () => {
    const withRolloff = { ...inputs, rolloffs: [{ endMonth: '2026-12', monthlyAmount: '10' }] };

    expect(portfolios({}, withRolloff)).toEqual(portfolios());
  });

  it('keeps an installment in burn until the year its last payment falls in has passed', () => {
    // Last payment June 2027 is the final month of year 1, so nothing is freed until year 2
    const withRolloff = { ...inputs, rolloffs: [{ endMonth: '2027-06', monthlyAmount: '10' }] };
    const { years } = projectPortfolio(withRolloff, { ...options, redirectRolloffs: true });

    expect(years.map((year) => year.contribution)).toEqual(['0', '100', '220', '220']);
    expect(years.map((year) => year.targetPrimary)).toEqual(['10000', '10000', '7000', '7000']);
  });

  it('never lets a negative surplus take the portfolio below zero', () => {
    const spending = { ...inputs, startingPortfolio: '100', annualContribution: '-300' };

    expect(portfolios({}, spending)).toEqual(['100', '0', '0', '0']);
  });

  it('keeps full precision between years and rounds half up on output', () => {
    const cents: ProjectionInputs = {
      ...inputs,
      decimals: 2,
      startingPortfolio: '1000.05',
      annualContribution: '0.005',
      annualBurn: '100',
    };
    const { years } = projectPortfolio(cents, { ...options, realReturnPct: '4.5' });

    // 1000.05 * 1.045 + 0.005 = 1045.05725; the next year starts from that, not from 1045.06
    expect(years[1]?.portfolio).toBe('1045.06');
    expect(years[2]?.portfolio).toBe('1092.09');
    expect(years[0]?.targetConservative).toBe('2857.14');
  });

  it('does exact decimal arithmetic where binary floats drift', () => {
    const drift = {
      ...inputs,
      decimals: 2 as const,
      startingPortfolio: '0.1',
      annualContribution: '0.2',
    };

    expect(projectPortfolio(drift, { ...options, realReturnPct: '0' }).years[1]?.portfolio).toBe(
      '0.30'
    );
    const large = { ...inputs, startingPortfolio: '9007199254740993', annualContribution: '0' };
    expect(projectPortfolio(large, { ...options, realReturnPct: '0' }).years[3]?.portfolio).toBe(
      '9007199254740993'
    );
  });

  it('reports the gap between the rounded portfolio and its target', () => {
    const close = { ...inputs, startingPortfolio: '9000', horizonYears: 2 };

    expect(projectPortfolio(close, options).years.map((year) => year.gapPrimary)).toEqual([
      '-1000',
      '0',
      '1100',
    ]);
  });

  it('reports the first year each target is covered', () => {
    const close = { ...inputs, startingPortfolio: '9000', horizonYears: 4 };
    const projection = projectPortfolio(close, options);

    // 9000, 10000, 11100, 12310
    expect(projection.reachesPrimary?.index).toBe(1);
    expect(projection.reachesConservative?.index).toBe(3);
    expect(projectPortfolio(inputs, options).reachesPrimary).toBeNull();
  });

  it('projects by calendar year when no birth year is set', () => {
    const { years } = projectPortfolio({ ...inputs, birthYear: null }, options);

    expect(years.every((year) => year.age === null)).toBe(true);
    expect(years[3]?.year).toBe(2029);
  });

  it('rejects input that is not a number', () => {
    expect(() => projectPortfolio({ ...inputs, startingPortfolio: 'abc' }, options)).toThrow();
    expect(() => projectPortfolio(inputs, { ...options, realReturnPct: 'Infinity' })).toThrow();
  });
});

describe('projection helpers', () => {
  it('finds the row for an age', () => {
    const projection = projectPortfolio(inputs, options);

    expect(yearAtAge(projection, 42)?.portfolio).toBe('1420');
    expect(yearAtAge(projection, 70)).toBeNull();
  });

  it('projects to the top of the target age range, at least five years', () => {
    expect(projectionHorizon('2026-06-15', 1986)).toBe(20);
    expect(projectionHorizon('2026-06-15', 1968)).toBe(5);
    expect(projectionHorizon('2026-06-15', null)).toBe(25);
  });

  it('names the target multiple of a withdrawal rate', () => {
    expect(targetMultiple('4.0')).toBe('25');
    expect(targetMultiple('3.5')).toBe('28.6');
  });
});
