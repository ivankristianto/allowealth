import { expect, test } from 'bun:test';
import { loanCalculator } from './loan-calculator';
import { accepts, scheduleEntries } from './scenario';
import { loan } from './loan';
import { formatMoneyString } from '@/lib/fire/format';

const example = loanCalculator.example('IDR');
const evaluate = (changes: Record<string, string>) =>
  loanCalculator.evaluate({ ...example, ...changes }, 'IDR', '2030-12');
const money = (value: string) => formatMoneyString(value, 'IDR');

test('shows the actual first and last payments and the instalment at each reset', () => {
  const result = evaluate({ changes: '36:11,60:10', extra: '1000000', oneOff: '1:500000' });
  if (result.state !== 'ready') throw Error(result.prompt);
  const expected = loan({
    amount: '600000000',
    digits: 2,
    months: 180,
    method: 'annuity',
    ratePeriods: [
      { annualRate: '4', months: 36 },
      { annualRate: '11', months: 24 },
      { annualRate: '10', months: 120 },
    ],
    extraMonthly: '1000000',
    extraPayments: [{ month: 1, amount: '500000' }],
  });
  const { view } = result;
  expect(view.figure).toBe(money(expected.monthly[1]!.payment));
  expect(view.comparison.facts[0]).toMatchObject({ amount: expected.monthly[1]!.payment });
  expect(view.split[0]?.text).toContain('Rp1.000.000 extra each month');
  expect(view.split[1]?.text).toContain('Rp500.000 one-off');
  expect(view.split[1]?.text).toContain(money(expected.monthly[0]!.payment));
  expect(view.details).toContain(money(expected.payments[2]!.payment));
  expect(view.tables.monthly?.at(-1)).toContain(money(expected.monthly.at(-1)!.payment));
  expect(view.note.strong).toContain(money(expected.interestSaved));
  expect(view.note.strong).toContain(String(expected.monthsSaved));
  expect(view.note.text).toMatch(/drops.*interest.*no fee.*Many lenders do not/);
  expect(view.charts.owed?.series[1]?.tone).toBe('baseline');
});

test('restores multiple timed entries and incomplete edits without accepting malformed storage', () => {
  const changes = loanCalculator.fields.changes!;
  const oneOff = loanCalculator.fields.oneOff!;
  expect(accepts(changes, '12:5.1234,48:8,:')).toBe(true);
  expect(accepts(oneOff, '12:5.1234')).toBe(false);
  expect(accepts(oneOff, '12:1000.50,24:3000')).toBe(true);
  expect(accepts(changes, '12:4:8')).toBe(false);
  expect(accepts(changes, '12:invalid')).toBe(false);
  expect(scheduleEntries('12:5.25,48:8,:')).toEqual([
    { time: '12', amount: '5.25' },
    { time: '48', amount: '8' },
    { time: '', amount: '' },
  ]);
});

test('marks the offending row for overlapping or out-of-term changes and extras', () => {
  for (const [name, value, key] of [
    ['changes', '36:4,24:6', 'changes.1.time'],
    ['changes', '180:5', 'changes.0.time'],
    ['oneOff', '181:10', 'oneOff.0.time'],
  ] as const) {
    const result = evaluate({ [name]: value });
    expect(result.state === 'invalid' && result.errors[key]).toBeTruthy();
  }
});

test('explains precision without suggesting extra payments', () => {
  const result = evaluate({ amount: '100', months: '600', rate: '12', extra: '1' });
  expect(result.state).toBe('invalid');
  if (result.state === 'invalid') {
    expect(result.errors.months).toContain('shorter term');
    expect(result.errors.months).not.toContain('extra');
  }
});

test('dates the final part-year from the workspace month and aligns both balances', () => {
  const result = evaluate({ months: '18', rate: '0', amount: '1800', extra: '100' });
  if (result.state !== 'ready') throw Error(result.prompt);
  const { split, charts } = result.view;
  expect(split[1]?.text).toBe('Paid off in Sep 2031.');
  expect(charts.owed?.elapsedMonths).toEqual([0, 9, 12, 18]);
  expect(charts.owed?.series[0]?.amounts).toEqual(['1800', '0.00', null, null]);
  expect(charts.owed?.series[1]?.amounts[1]).toBe('900.00');
  expect(charts.paid?.elapsedMonths).toEqual([9]);
});

test('empty rows leave the answer alone and only valid changes advance the timeline', () => {
  expect(evaluate({ changes: ':', oneOff: ':' })).toEqual(evaluate({}));
  expect(evaluate({ months: '', changes: '36:11', oneOff: '12:1' })).toEqual({
    state: 'incomplete',
    prompt: 'Enter the loan term.',
  });
  for (const changes of ['200:5,36:7', '48:1234,36:7']) {
    const result = evaluate({ changes });
    expect(result.state === 'invalid' && Object.keys(result.errors)).toHaveLength(1);
  }
});

test('quotes the scheduled instalment when a reset coincides with payoff', () => {
  const result = loanCalculator.evaluate(
    {
      ...example,
      amount: '12100',
      months: '24',
      rate: '0',
      changes: '12:5',
      extra: '500',
      oneOff: '14:100',
    },
    'USD',
    '2030-12'
  );
  if (result.state !== 'ready') throw Error(result.prompt);
  const expected = loan({
    amount: '12100',
    months: 24,
    method: 'annuity',
    ratePeriods: [
      { months: 12, annualRate: '0' },
      { months: 12, annualRate: '5' },
    ],
    extraMonthly: '500',
  });
  expect(result.view.details).toContain(formatMoneyString(expected.payments[1]!.payment, 'USD'));
  expect(result.view.details).toContain('after payoff');
  expect(result.view.scenario).not.toContain('month 14');
  expect(result.view.tableSummaries?.yearly).toContain('$50.17');
});

test('asks for the focused amount after reset and explains an ineffective extra', () => {
  expect(evaluate({ amount: '', months: '' })).toMatchObject({
    prompt: 'Enter a loan amount above zero.',
  });
  const result = evaluate({ oneOff: '180:1000' });
  if (result.state !== 'ready') throw Error(result.prompt);
  expect(result.view.note.text).toContain('do not change');
  expect(result.view.note.strong).toBeUndefined();
});
