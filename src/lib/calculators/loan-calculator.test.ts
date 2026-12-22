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
  expect(view.figure).toBe(money(expected.monthly[0]!.payment));
  expect(view.split[0]?.text).toContain('Rp1.500.000 extra');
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
  expect(charts.owed?.series[1]?.amounts[1]).toBe('900.00');
  expect(charts.paid?.elapsedMonths).toEqual([9]);
});
