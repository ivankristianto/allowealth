import { describe, expect, it } from 'bun:test';
import { compareOptions, partTimeIncomeRange, type ComparisonChoices } from './fire-options';
import { projectPortfolio, type ProjectionInputs, type ProjectionOptions } from './fire-projection';

const inputs: ProjectionInputs = {
  asOf: '2026-06-15',
  birthYear: 1988,
  decimals: 0,
  startingPortfolio: '1600000000',
  excessCash: '400000000',
  annualContribution: '180000000',
  annualBurn: '240000000',
  primarySwrPct: '4.0',
  conservativeSwrPct: '3.5',
  rolloffs: [],
  horizonYears: 22,
};
const options: ProjectionOptions = {
  realReturnPct: '4.5',
  deployExcessCash: false,
  redirectRolloffs: false,
  annualTrim: '0',
};
const choices: ComparisonChoices = {
  stopWorkIndex: 17,
  partTimeIncome: '10000000',
  withdrawal: 'primary',
};

function compare({
  input = {},
  option = {},
  choice = {},
}: {
  input?: Partial<ProjectionInputs>;
  option?: Partial<ProjectionOptions>;
  choice?: Partial<ComparisonChoices>;
} = {}) {
  const mergedInputs = { ...inputs, ...input };
  const mergedOptions = { ...options, ...option };
  const projection = projectPortfolio(mergedInputs, mergedOptions);
  const result = compareOptions(mergedInputs, mergedOptions, projection, {
    ...choices,
    ...choice,
  });
  return { projection, result };
}

const indexes = (result: ReturnType<typeof compare>['result']) => [
  result.keepSaving.index,
  result.stopSaving.index,
  result.partTime.index,
];

describe('compareOptions', () => {
  it('finds the first year of each option', () => {
    const floats = [1600];
    for (let index = 1; index <= 22; index += 1) floats.push(floats[index - 1]! * 1.045 + 180);
    const { projection, result } = compare();

    expect(indexes(result)).toEqual([
      floats.findIndex((value) => value >= 6000),
      floats.findIndex((value, index) => index <= 17 && value * 1.045 ** (17 - index) >= 6000),
      floats.findIndex((value) => value >= 3000),
    ]);
    expect(indexes(result)).toEqual([14, 9, 6]);
    expect(result.partTime.needed).toBe('3000000000');
    expect(result.stopSaving.portfolio[0]).toBe(projection.years[9]!.portfolio);
    expect(result.stopSaving.portfolio).toHaveLength(9);
    expect(result.partTime.portfolio).toHaveLength(17);
  });

  const simulatorSettings: Partial<ProjectionOptions>[] = [
    {},
    { realReturnPct: '7.5' },
    { deployExcessCash: true },
    { redirectRolloffs: true },
    { annualTrim: '24000000' },
    { deployExcessCash: true, redirectRolloffs: true, annualTrim: '24000000' },
  ];
  for (const option of simulatorSettings) {
    it(`keeps saving until the year the simulator gives for ${JSON.stringify(option)}`, () => {
      const input = { rolloffs: [{ endMonth: '2028-03', monthlyAmount: '3000000' }] };
      const primary = compare({ input, option });
      const cautious = compare({ input, option, choice: { withdrawal: 'conservative' } });

      expect(primary.result.keepSaving.index).toBe(primary.projection.reachesPrimary!.index);
      expect(cautious.result.keepSaving.index).toBe(cautious.projection.reachesConservative!.index);
      expect(cautious.result.keepSaving.index!).toBeGreaterThan(primary.result.keepSaving.index!);
    });
  }

  it('lowers what is needed after an installment ends only when it is redirected', () => {
    const input = { rolloffs: [{ endMonth: '2028-03', monthlyAmount: '3000000' }] };

    expect(compare({ input }).result.stopSaving.needed).toBe('6000000000');
    const redirected = compare({ input, option: { redirectRolloffs: true } }).result;
    expect(redirected.stopSaving.needed).toBe('5100000000');
    expect(redirected.partTime.needed).toBe('2100000000');
  });

  it('charges only the spending the installment still causes in the year it ends', () => {
    const { result } = compare({
      input: {
        startingPortfolio: '6000000000',
        rolloffs: [{ endMonth: '2026-12', monthlyAmount: '1000000' }],
      },
      option: { realReturnPct: '4', redirectRolloffs: true },
      choice: { partTimeIncome: '0' },
    });

    expect(result.partTime.portfolio.slice(0, 3)).toEqual([
      '6000000000',
      '6006000000',
      '6018240000',
    ]);
  });

  it('reports no year when an option is out of reach', () => {
    const { result } = compare({
      input: { startingPortfolio: '0', annualContribution: '-5000000' },
    });

    expect(indexes(result)).toEqual([null, null, null]);
    expect(result.keepSaving.needed).toBe('6000000000');
    expect(result.stopSaving.portfolio).toEqual([]);
    expect(result.partTime.portfolio).toEqual([]);
  });

  it('never stops saving after the chosen year', () => {
    expect(compare({ choice: { stopWorkIndex: 10 } }).result.stopSaving.index).toBeNull();
    expect(compare({ choice: { stopWorkIndex: 14 } }).result.stopSaving.index).toBe(12);
    expect(compare({ choice: { stopWorkIndex: 99 } }).result.stopWorkIndex).toBe(22);
  });

  it('starts today with nothing invested when part-time income covers all spending', () => {
    for (const partTimeIncome of ['20000000', '30000000']) {
      const { result } = compare({
        input: { startingPortfolio: '0' },
        choice: { partTimeIncome },
      });
      expect(result.partTime).toMatchObject({ index: 0, needed: '0' });
      expect(new Set(result.partTime.portfolio)).toEqual(new Set(['0']));
    }
  });

  it('gives today for every option once the target is covered', () => {
    const { result } = compare({ input: { startingPortfolio: '6000000000' } });

    expect(indexes(result)).toEqual([0, 0, 0]);
  });

  it('keeps cents and very large amounts exact', () => {
    const { result } = compare({
      input: {
        decimals: 2,
        startingPortfolio: '123456789012345.67',
        annualContribution: '0',
        annualBurn: '4938271560493.83',
      },
      choice: { stopWorkIndex: 1, partTimeIncome: '0.01' },
    });

    expect(result.stopSaving.portfolio).toEqual(['123456789012345.67', '129012344517901.23']);
    expect(result.keepSaving).toEqual({ index: 1, needed: '123456789012345.75' });
    expect(result.partTime).toMatchObject({ index: 0, needed: '123456789012342.75' });
  });
});

describe('partTimeIncomeRange', () => {
  it('spans one step to at least a month of spending and starts near half', () => {
    expect(partTimeIncomeRange('240000000')).toEqual({
      min: '1000000',
      max: '20000000',
      step: '1000000',
      value: '10000000',
    });
    expect(partTimeIncomeRange('40000')).toEqual({
      min: '200',
      max: '3400',
      step: '200',
      value: '1600',
    });
    expect(partTimeIncomeRange('0')).toEqual({ min: '1', max: '2', step: '1', value: '1' });
  });
});
