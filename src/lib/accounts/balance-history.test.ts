import { describe, expect, test } from 'bun:test';
import Decimal from 'decimal.js';
import { withHiddenDecimals } from '@/lib/formatting/hidden-decimals-context';
import {
  buildBalanceMonths,
  chartWindow,
  monthBreakdown,
  monthKey,
  type BalanceAccount,
  type BalanceFlow,
  type BalanceMonth,
  type BalanceMonthsInput,
} from './balance-history';

const DECEMBER = { year: 2026, month: 12 };
const day = (year: number, month: number, date: number) => new Date(year, month - 1, date, 12);

const account = (overrides: Partial<BalanceAccount> = {}): BalanceAccount => ({
  type: 'bank_account',
  account_class: 'liquid',
  currency: 'IDR',
  balance: '1000',
  initial_balance: '1000',
  status: 'active',
  last_updated: day(2026, 12, 20),
  created_at: day(2026, 1, 1),
  ...overrides,
});
const card = (overrides: Partial<BalanceAccount> = {}) =>
  account({ type: 'credit_card', account_class: 'debt', ...overrides });
const fund = (overrides: Partial<BalanceAccount> = {}) =>
  account({ type: 'mutual_fund', account_class: 'non_liquid', ...overrides });

const flow = (date: Date, moneyIn: number | string, moneyOut: number | string): BalanceFlow => ({
  day: date.toISOString().slice(0, 10),
  source: 'transactions',
  in: moneyIn,
  out: moneyOut,
});
const entry = (date: Date, balance: string, repeatsBalance = false) => ({
  recorded_at: date,
  balance,
  repeatsBalance,
});

const build = (input: Partial<BalanceMonthsInput>) =>
  buildBalanceMonths({
    account: account(),
    timeZone: 'UTC',
    current: DECEMBER,
    window: chartWindow(DECEMBER, DECEMBER),
    entries: [],
    entryBefore: null,
    flows: [],
    ...input,
  });

const rowsOf = (owner: BalanceAccount, month: BalanceMonth, tracksMoneyMoved = true) =>
  monthBreakdown(owner, month, tracksMoneyMoved).rows.map(({ label, value }) => [label, value]);

function expectRowsToAddUp(owner: BalanceAccount, month: BalanceMonth) {
  const amounts = monthBreakdown(owner, month, true).rows.map(({ value }) =>
    new Decimal(value.replace('−', '-').replace(/[^\d-]/g, '')).toNumber()
  );
  const end = amounts.pop();
  expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBe(end!);
}

describe('chartWindow', () => {
  test('ends now for a recent month and at the selected month for an older one', () => {
    expect(chartWindow({ year: 2026, month: 1 }, DECEMBER)).toEqual({
      first: { year: 2026, month: 1 },
      last: DECEMBER,
    });
    expect(chartWindow({ year: 2025, month: 12 }, DECEMBER)).toEqual({
      first: { year: 2025, month: 1 },
      last: { year: 2025, month: 12 },
    });
  });
});

describe('a bank account', () => {
  const owner = account({ balance: '1450' });
  const entryBefore = entry(day(2025, 12, 31), '1000');

  test('adds up from the start through money in, money out and what is not explained', () => {
    const month = build({
      account: owner,
      entryBefore,
      entries: [entry(day(2026, 11, 30), '1200')],
      flows: [flow(day(2026, 12, 5), 500, 0), flow(day(2026, 12, 6), 0, 150)],
    }).at(-1)!;

    expect(rowsOf(owner, month)).toEqual([
      ['Started with', 'Rp1.200'],
      ['Money in', '+Rp500'],
      ['Money out', '−Rp150'],
      ['Not explained', '−Rp100'],
      ['Now', 'Rp1.450'],
    ]);
    expectRowsToAddUp(owner, month);
    expect(monthBreakdown(owner, month, true).notes).toEqual([
      'The recorded balance is lower than the transactions add up to. One may be missing.',
    ]);
  });

  test('leaves out "Not explained" when the transactions account for everything', () => {
    const month = build({ account: owner, entryBefore, flows: [flow(day(2026, 12, 5), 450, 0)] });
    expect(rowsOf(owner, month.at(-1)!).map(([label]) => label)).toEqual([
      'Started with',
      'Money in',
      'Money out',
      'Now',
    ]);
  });

  test('separates transactions dated after the balance from a real gap', () => {
    const month = build({
      account: owner,
      entryBefore,
      flows: [flow(day(2026, 12, 5), 450, 0), flow(day(2026, 12, 28), 0, 70)],
    }).at(-1)!;

    expect(month.unexplained.toNumber()).toBe(0);
    expect(rowsOf(owner, month)).toContainEqual(['Money out', '−Rp70']);
    expect(rowsOf(owner, month)).toContainEqual(['Not in this balance', '+Rp70']);
    expectRowsToAddUp(owner, month);
  });

  test('carries the last balance into a month without one and says so', () => {
    const months = build({
      account: owner,
      entryBefore,
      entries: [entry(day(2026, 9, 30), '1300')],
      flows: [flow(day(2026, 10, 3), 0, 40)],
    });
    const october = months.find((month) => month.month === 10)!;

    expect(october.isRecorded).toBe(false);
    expect(october.end.toNumber()).toBe(1300);
    expectRowsToAddUp(owner, october);
    expect(monthBreakdown(owner, october, true).notes[0]).toBe(
      'No balance was recorded in October 2026. This is the one from 30 September 2026.'
    );
  });

  test('uses the last of several balances in one month', () => {
    const months = build({
      account: owner,
      entryBefore,
      entries: [entry(day(2026, 11, 29), '900'), entry(day(2026, 11, 29), '1250')],
    });
    expect(months.at(-2)!.end.toNumber()).toBe(1250);
  });

  test('does not take a transfer the balance already counted for a new balance', () => {
    const months = build({
      account: owner,
      entryBefore,
      entries: [
        entry(day(2026, 11, 20), '900'),
        entry(day(2026, 11, 28), '900', true),
        entry(day(2026, 12, 2), '900', true),
      ],
      flows: [flow(day(2026, 11, 5), 0, 100), flow(day(2026, 11, 25), 0, 30)],
    });
    const november = months.at(-2)!;
    expect(rowsOf(owner, november)).toEqual([
      ['Started with', 'Rp1.000'],
      ['Money in', 'Rp0'],
      ['Money out', '−Rp130'],
      ['Not in this balance', '+Rp30'],
      ['Ended with', 'Rp900'],
    ]);
    expect(november.asOfDay).toBe('2026-11-20');
  });

  test("counts a transaction on the balance's own day in the workspace time zone", () => {
    const early = account({ balance: '900', last_updated: new Date('2026-12-04T22:00:00Z') });
    const input = { account: early, entryBefore, flows: [flow(day(2026, 12, 5), 0, 100)] };
    expect(
      build({ ...input, timeZone: 'Asia/Jakarta' })
        .at(-1)!
        .unexplained.toNumber()
    ).toBe(0);
    expect(
      build({ ...input, timeZone: 'UTC' })
        .at(-1)!
        .afterBalance.toNumber()
    ).toBe(100);
  });

  test('points to earlier transactions that the starting balance left out', () => {
    const later = account({ balance: '1100' });
    const months = build({
      account: later,
      entryBefore,
      entries: [entry(day(2026, 11, 28), '1200')],
      flows: [flow(day(2026, 11, 29), 0, 100)],
    });
    expect(rowsOf(later, months.at(-2)!)).toContainEqual(['Not in this balance', '+Rp100']);
    expect(rowsOf(later, months.at(-1)!)).toContainEqual(['Not explained', '−Rp100']);
    expect(monthBreakdown(later, months.at(-1)!, true).notes[0]).toContain(
      'Transactions from earlier months (−Rp100) were not in the starting balance'
    );
  });

  test('says "Ended with" for the month a closed account closed in', () => {
    const closed = account({ balance: '0', status: 'closed' });
    const month = build({ account: closed, entryBefore }).at(-1)!;
    expect(rowsOf(closed, month).at(-1)).toEqual(['Ended with', 'Rp0']);
  });

  test('starts at the month it opened, from its opening balance', () => {
    const opened = account({ balance: '900', created_at: day(2026, 10, 5) });
    const months = build({
      account: opened,
      entries: [entry(day(2026, 10, 5), '1000'), entry(day(2026, 10, 31), '800')],
      flows: [flow(day(2026, 10, 9), 0, 200)],
    });

    expect(months.map(monthKey)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(rowsOf(opened, months[0]!)).toEqual([
      ['First balance', 'Rp1.000'],
      ['Money in', 'Rp0'],
      ['Money out', '−Rp200'],
      ['Ended with', 'Rp800'],
    ]);
  });

  test('shows only the balance when nothing earlier is recorded', () => {
    const imported = account({ initial_balance: '5000' });
    const [first] = build({ account: imported, entries: [entry(day(2026, 11, 30), '700')] });
    expect(rowsOf(imported, first!)).toEqual([['Ended with', 'Rp700']]);
  });

  test('keeps negative, zero and very large amounts exact', () => {
    const large = account({ balance: '-9876543210123.45' });
    const month = build({
      account: large,
      entryBefore: entry(day(2025, 12, 31), '0'),
      flows: [flow(day(2026, 12, 2), '0.10', '9876543210123.55')],
    }).at(-1)!;
    expect(month.unexplained.isZero()).toBe(true);
    expect(month.end.toFixed()).toBe('-9876543210123.45');
  });

  test('does not drift on cents and explains rounding when decimals are hidden', () => {
    const dollars = account({ currency: 'USD', balance: '1.00' });
    const month = build({
      account: dollars,
      entryBefore: entry(day(2025, 12, 31), '0.10'),
      flows: [flow(day(2026, 12, 2), '0.50', 0), flow(day(2026, 12, 3), '0.40', 0)],
    }).at(-1)!;
    expect(month.unexplained.isZero()).toBe(true);
    expect(monthBreakdown(dollars, month, true).notes).toEqual([]);

    const uneven = build({
      account: account({ currency: 'USD', balance: '1.00' }),
      entryBefore: entry(day(2025, 12, 31), '0.50'),
      flows: [flow(day(2026, 12, 2), '0.50', 0)],
    }).at(-1)!;
    withHiddenDecimals(['USD'], () => {
      expect(monthBreakdown(dollars, uneven, true).notes).toEqual([
        'Decimals are hidden, so these amounts can be off by a small rounding.',
      ]);
    });
  });
});

describe('a credit card', () => {
  test('walks back from the ledger, with purchases raising what is owed', () => {
    const owner = card({ balance: '700' });
    const months = build({
      account: owner,
      entryBefore: entry(day(2025, 6, 1), '0'),
      cardStartOfLastMonth: '1000',
      flows: [flow(day(2026, 11, 4), 200, 600), flow(day(2026, 12, 4), 1000, 700)],
    });

    expect(months.at(-3)!.end.toNumber()).toBe(600);
    expect(months.at(-2)!.end.toNumber()).toBe(1000);
    expect(rowsOf(owner, months.at(-1)!)).toEqual([
      ['Owed at the start', 'Rp1.000'],
      ['Purchases', '+Rp700'],
      ['Payments', '−Rp1.000'],
      ['Owed now', 'Rp700'],
    ]);
    expect(months.every((month) => month.isRecorded)).toBe(true);
  });

  test('names purchases dated after this month instead of calling them missing', () => {
    const owner = card({ balance: '250' });
    const month = build({ account: owner, cardStartOfLastMonth: '200' }).at(-1)!;
    expect(rowsOf(owner, month)).toContainEqual(['Dated after this month', '+Rp50']);
    expect(monthBreakdown(owner, month, true).notes).toEqual([
      'Transactions with a later date already count in what is owed.',
    ]);
  });

  test('explains a balance below zero', () => {
    const owner = card({ balance: '-50' });
    const month = build({
      account: owner,
      cardStartOfLastMonth: '0',
      entryBefore: entry(day(2025, 6, 1), '0'),
      flows: [flow(day(2026, 12, 4), 50, 0)],
    }).at(-1)!;
    expect(rowsOf(owner, month).at(-1)).toEqual(['Owed now', '−Rp50']);
    expect(monthBreakdown(owner, month, true).notes).toContain(
      'Below zero means the card is in credit.'
    );
  });
});

describe('a loan', () => {
  test('counts money out as borrowed and leaves interest unexplained', () => {
    const owner = account({ type: 'loan', account_class: 'debt', balance: '930' });
    const month = build({
      account: owner,
      entryBefore: entry(day(2025, 12, 31), '1000'),
      flows: [flow(day(2026, 12, 4), 100, 20)],
    }).at(-1)!;
    expect(rowsOf(owner, month)).toEqual([
      ['Owed at the start', 'Rp1.000'],
      ['Borrowed', '+Rp20'],
      ['Payments', '−Rp100'],
      ['Not explained', '+Rp10'],
      ['Owed now', 'Rp930'],
    ]);
    expect(monthBreakdown(owner, month, true).notes[0]).toContain('Interest may have been added');

    const lower = account({ type: 'loan', account_class: 'debt', balance: '900' });
    const [note] = monthBreakdown(
      lower,
      build({ account: lower, entryBefore: entry(day(2025, 12, 31), '1000') }).at(-1)!,
      true
    ).notes;
    expect(note).toContain('A payment may be missing.');
  });
});

describe('an investment', () => {
  const entryBefore = entry(day(2025, 12, 31), '1000');
  const monthFor = (owner: BalanceAccount, flows: BalanceFlow[] = []) =>
    build({ account: owner, entryBefore, flows }).at(-1)!;

  test('shows a market gain or loss next to the money put in', () => {
    const changesAt = (balance: string) => {
      const owner = fund({ balance });
      return rowsOf(owner, monthFor(owner, [flow(day(2026, 12, 4), 100, 0)])).slice(1, -1);
    };
    expect(changesAt('1150')).toEqual([
      ['Money put in', '+Rp100'],
      ['Market gain', '+Rp50'],
    ]);
    expect(changesAt('1040')).toEqual([
      ['Money put in', '+Rp100'],
      ['Market loss', '−Rp60'],
    ]);
  });

  test('does not count money added after the last valuation as a gain', () => {
    const owner = fund({ balance: '1130' });
    const month = build({
      account: owner,
      entryBefore,
      entries: [entry(day(2026, 11, 28), '1000')],
      flows: [flow(day(2026, 11, 29), 100, 0)],
    }).at(-1)!;
    expect(rowsOf(owner, month)).toEqual([
      ['Started with', 'Rp1.000'],
      ['Money put in', 'Rp0'],
      ['From earlier months', '+Rp100'],
      ['Market gain', '+Rp30'],
      ['Now', 'Rp1.130'],
    ]);
    expectRowsToAddUp(owner, month);
  });

  test('does not call it a market gain when no money moved is recorded', () => {
    const owner = fund({ balance: '1150' });
    expect(rowsOf(owner, monthFor(owner), false)).toContainEqual(['Change in value', '+Rp150']);
  });

  test('counts recorded contributions apart from the page strip', () => {
    const owner = fund({ balance: '1150' });
    const month = monthFor(owner, [{ day: '2026-12-03', source: 'cashflows', in: '120', out: 0 }]);
    expect(month.moneyIn.toNumber()).toBe(0);
    expect(rowsOf(owner, month)).toEqual([
      ['Started with', 'Rp1.000'],
      ['Contributions', '+Rp120'],
      ['Market gain', '+Rp30'],
      ['Now', 'Rp1.150'],
    ]);
  });

  test('calls what a time deposit gained interest and other changes', () => {
    const owner = fund({ type: 'time_deposit', balance: '1010' });
    expect(rowsOf(owner, monthFor(owner))).toContainEqual(['Interest and other changes', '+Rp10']);
  });
});
