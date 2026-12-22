import { describe, expect, test } from 'bun:test';
import { compoundCalculator } from './compound-calculator';
import { savingsCalculator } from './savings-calculator';
import {
  blankScenario,
  evaluateScenario,
  isAsked,
  readScenario,
  withQuestionOf,
  writeScenario,
} from './scenario';

const example = { values: compoundCalculator.example('IDR'), fromAccount: [] };

function linkFor(scenario: Parameters<typeof writeScenario>[2]): URLSearchParams {
  const params = new URLSearchParams('tab=compound');
  writeScenario(params, compoundCalculator, scenario, 'IDR');
  return params;
}

describe('scenario links', () => {
  test('a link brings back every input and names its currency', () => {
    const params = linkFor(example);
    expect(params.get('currency')).toBe('IDR');
    expect(params.get('tab')).toBe('compound');
    expect(readScenario(params, compoundCalculator)).toEqual(example);
  });

  test('an amount copied from an account never reaches the link', () => {
    const values = { ...example.values, principal: '87654321.09' };
    const params = linkFor({ values, fromAccount: ['principal'] });
    expect(params.toString()).not.toContain('87654321');

    const opened = readScenario(params, compoundCalculator)!;
    expect(opened.values.principal).toBe('');
    expect(opened.values.contribution).toBe('500000');
    expect(evaluateScenario(compoundCalculator, opened, 'IDR', '2026-12')).toMatchObject({
      state: 'incomplete',
      prompt: 'This link leaves out an amount copied from an account. Enter it to see the answer.',
    });
  });

  test('an empty form leaves the link clean', () => {
    expect(linkFor(blankScenario(compoundCalculator)).toString()).toBe('tab=compound');
  });

  test('a hand-edited link cannot put anything but plain values in the form', () => {
    const params = new URLSearchParams({
      principal: '<b>1</b>',
      contribution: '-5',
      rate: '4.5',
      months: '1e3',
      every: 'daily',
    });
    expect(readScenario(params, compoundCalculator)?.values).toEqual({
      ...blankScenario(compoundCalculator).values,
      rate: '4.5',
    });
    expect(readScenario(new URLSearchParams('tab=loan'), compoundCalculator)).toBeNull();
  });
});

describe('a calculator with two questions', () => {
  const values = { ...savingsCalculator.example('IDR'), question: 'time' };

  test('asks only for the fields of the chosen question', () => {
    expect(isAsked(savingsCalculator, 'monthly', values)).toBe(true);
    expect(isAsked(savingsCalculator, 'months', values)).toBe(false);
    expect(isAsked(savingsCalculator, 'target', values)).toBe(true);
  });

  test('an emptied form keeps the question', () => {
    const blank = blankScenario(savingsCalculator).values;
    expect(withQuestionOf(savingsCalculator, blank, values)).toEqual({
      ...blank,
      question: 'time',
    });
  });
});
