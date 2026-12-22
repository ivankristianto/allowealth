import { describe, expect, test } from 'bun:test';
import { compoundCalculator } from './compound-calculator';
import type { CalculatorView } from './view';

const base = {
  principal: '100',
  contribution: '',
  every: 'monthly',
  at: 'end',
  rate: '10',
  months: '24',
  compounding: 'yearly',
};

const evaluate = (values: Partial<typeof base>) =>
  compoundCalculator.evaluate({ ...base, ...values }, 'USD', '2026-12');

function view(values: Partial<typeof base> = {}): CalculatorView {
  const evaluation = evaluate(values);
  if (evaluation.state !== 'ready') throw new Error(`Expected an answer, got ${evaluation.state}`);
  return evaluation.view;
}

describe('compound interest', () => {
  test('answers in a sentence with the balance and its two parts', () => {
    expect(view()).toMatchObject({
      lead: 'After 2 years you have',
      figure: '$121',
      split: [
        { text: 'You put in $100.', tone: 'own' },
        { text: 'Interest adds $21 (17%).', tone: 'growth' },
      ],
    });
  });

  test('stacks the starting amount and contributions apart from interest', () => {
    const { charts, tables } = view({ contribution: '50', every: 'yearly' });
    const [own, interest] = charts.balance!.series;
    expect(own!.amounts).toEqual(['150.00', '200.00']);
    expect(interest!.amounts).toEqual(['10.00', '26.00']);
    expect(charts.balance!.total!.amounts).toEqual(['160.00', '226.00']);
    expect(tables.yearly![0]).toEqual(['Start', '$100', '$0', '$100']);
  });

  test('names a last part-year by its months', () => {
    const { charts, tables, lead } = view({ months: '18' });
    expect(lead).toBe('After 1 year 6 months you have');
    expect(charts.balance!.elapsedMonths).toEqual([12, 18]);
    expect(tables.yearly!.at(-1)![0]).toBe('2 (6 months)');
  });

  test('asks for what is missing instead of marking an unfinished form wrong', () => {
    expect(evaluate({ principal: '', contribution: '0' })).toMatchObject({
      state: 'incomplete',
      prompt: 'Enter a starting amount or a regular contribution.',
    });
    expect(evaluate({ rate: '' }).state).toBe('incomplete');
    expect(evaluate({ months: '' }).state).toBe('incomplete');
    expect(view({ principal: '', contribution: '10' }).figure).toMatch(/^\$/);
  });

  test('marks each value the maths cannot take', () => {
    const evaluation = evaluate({
      principal: '1000000000000.01',
      contribution: '-5',
      rate: '150',
      months: '601',
    });
    expect(evaluation).toMatchObject({
      state: 'invalid',
      errors: {
        principal: 'Enter an amount from 0 to 1 trillion in USD.',
        contribution: 'Enter an amount from 0 to 1 trillion in USD.',
        rate: 'Type a rate from 0 to 100, with up to 4 decimals, for example 6.25.',
        months: 'Enter a term from 1 month to 50 years.',
      },
    });
    expect(evaluate({ principal: '1000000000000', months: '600' }).state).toBe('ready');
    expect(evaluate({ rate: '100' }).state).toBe('ready');
    expect(evaluate({ rate: '100.0001' }).state).toBe('invalid');
  });
});
