import { describe, expect, test } from 'bun:test';
import type { ScheduleCell, ScheduleHolding } from '@/lib/contracts/schedule';
import {
  cellLabel,
  formatDay,
  formatForeignAmount,
  formatGridAmount,
  formatPlainAmount,
  gridWidths,
  monthBarHeights,
  barAmountsFit,
  monthLines,
  monthPhase,
  monthState,
  monthStateLabel,
  ownerControl,
  ownerFirstName,
  paymentFacts,
  unmatchedLabel,
  longMonth,
  ribbonHeights,
  scheduleHref,
  selectedMonth,
  shortAmount,
  shortDay,
  shortMonth,
  termDates,
  termStatus,
  type MonthLine,
  type ScheduleViewState,
} from './view';

const STATE: ScheduleViewState = {
  path: '/schedule',
  year: 2026,
  owner: null,
  exact: false,
  month: '2026-04',
};
const HOLDING = { name: 'Gov Bond A', owner_name: 'Ayu', currency: 'IDR' as const };
const cell = (patch: Partial<ScheduleCell>): ScheduleCell => ({
  month: '2026-04',
  held: true,
  matures: false,
  basis: 'empty',
  amount: null,
  converted: null,
  expected: null,
  computed: null,
  override: null,
  fx_rate: null,
  payment_dates: [],
  estimated_date: null,
  estimated_date_source: null,
  received_date: null,
  unmatched_receipts: 0,
  ...patch,
});

describe('schedule view helpers', () => {
  test('month and day labels use one form', () => {
    expect(shortMonth('2026-04')).toBe('Apr');
    expect(longMonth('2026-04')).toBe('April 2026');
    expect(formatDay('2026-04-05')).toBe('5 Apr 2026');
    expect(shortDay('2026-04-05')).toBe('5 Apr');
  });

  test('links keep the state and drop the month when the year changes', () => {
    expect(scheduleHref(STATE)).toBe('/schedule?year=2026&m=2026-04');
    expect(scheduleHref({ ...STATE, exact: true })).toBe('/schedule?year=2026&m=2026-04');
    expect(scheduleHref(STATE, { owner: 'u1', exact: true })).toBe(
      '/schedule?year=2026&owner=u1&amounts=exact&m=2026-04'
    );
    expect(scheduleHref(STATE, { exact: false })).toBe(
      '/schedule?year=2026&amounts=thousands&m=2026-04'
    );
    expect(scheduleHref(STATE, { year: 2027 })).toBe('/schedule?year=2027');
    expect(scheduleHref(STATE, { month: '2026-05' })).toBe('/schedule?year=2026&m=2026-05');
  });

  test('the phone opens on the requested month, else the current one, else January', () => {
    const months = ['2026-01', '2026-02', '2026-03'];
    expect(selectedMonth('2026-02', months, '2026-03')).toBe('2026-02');
    expect(selectedMonth('2025-02', months, '2026-03')).toBe('2026-03');
    expect(selectedMonth(null, months, '2027-06')).toBe('2026-01');
  });

  test('grid amounts are exact digits without a symbol, or thousands on request', () => {
    expect(formatGridAmount('16500000', 'IDR', false)).toBe('16.500');
    expect(formatGridAmount('16500499', 'IDR', false)).toBe('16.500');
    expect(formatGridAmount('16500000', 'IDR', true)).toBe('16.500.000');
    expect(formatPlainAmount('960.5', 'USD')).toBe('960.50');
    expect(formatForeignAmount('412.25', 'USD', false)).toBe('$412');
    expect(formatForeignAmount('412.25', 'USD', true)).toBe('$412.25');
  });

  test('cell labels say the state in words', () => {
    expect(cellLabel(HOLDING, cell({ held: false }))).toBe('Gov Bond A, Ayu, April 2026: not held');
    expect(cellLabel(HOLDING, cell({ matures: true }))).toBe(
      'Gov Bond A, Ayu, April 2026: no payment, matures this month'
    );
    expect(cellLabel(HOLDING, cell({ basis: 'received', amount: '16500000' }))).toBe(
      'Gov Bond A, Ayu, April 2026: Rp16.500.000 received'
    );
    expect(
      cellLabel(
        HOLDING,
        cell({ basis: 'received', amount: '2100000', received_date: '2026-04-09' })
      )
    ).toBe('Gov Bond A, Ayu, April 2026: Rp2.100.000 received 9 Apr 2026');
    expect(
      cellLabel(
        HOLDING,
        cell({ basis: 'scheduled', amount: '2100000', estimated_date: '2026-04-12' })
      )
    ).toBe('Gov Bond A, Ayu, April 2026: Rp2.100.000 expected, estimated 12 Apr 2026');
    expect(cellLabel(HOLDING, cell({ basis: 'missed', amount: '0', expected: '2100000' }))).toBe(
      'Gov Bond A, Ayu, April 2026: expected Rp2.100.000, nothing received'
    );
  });

  test('two short first names stay as buttons; longer, repeated or more names use a menu', () => {
    const owners = (...names: string[]) => names.map((name) => ({ name }));
    expect(ownerControl([])).toBe('none');
    expect(ownerControl(owners('Ayu'))).toBe('none');
    expect(ownerControl(owners('Ayu', 'Budi Fixture'))).toBe('buttons');
    expect(ownerControl(owners('Daniel', 'Sarah'))).toBe('buttons');
    expect(ownerControl(owners('Alexandria', 'Bartholomew'))).toBe('menu');
    expect(ownerControl(owners('Ayu One', 'Ayu Two'))).toBe('menu');
    expect(ownerControl(owners('Ayu', 'Budi', 'Cici'))).toBe('menu');
    expect(ownerFirstName('  Budi  Fixture ')).toBe('Budi');
  });

  test('ribbon bars scale to the largest month and keep small months visible', () => {
    const months = ['100', '1', '0', ...Array(9).fill('50')];
    expect(ribbonHeights({ months, total: '0' }).slice(0, 4)).toEqual([100, 8, 0, 50]);
  });

  test('grid widths follow the longest figure, padding included, with a floor for ordinary amounts', () => {
    const usual = gridWidths(['3.275.000'], ['24.816.550'], true);
    const long = gridWidths(['1.480.326.000'], ['3.205.117.460'], true);
    // Ten characters, 1rem of cell padding and a pixel of border per month
    expect(usual.monthsRem).toBeCloseTo(12 * (10 * 0.4875 + 1 + 0.0625));
    expect(usual.yearRem).toBeCloseTo(11 * 0.4875 + 1.5 + 0.0625);
    expect(long.monthsRem).toBeCloseTo(12 * (13 * 0.4875 + 1 + 0.0625));
    expect(long.yearRem).toBeGreaterThan(usual.yearRem);
    // Six-digit thousands beside the 11.5rem name column must fit the 926px card of a 1280px window
    const thousands = gridWidths(['24.731'], ['148.602'], false);
    expect((11.5 + thousands.monthsRem + thousands.yearRem) * 16).toBeLessThan(926);
    // An 11-digit total in thousands needs its own width whatever the name column is
    expect(gridWidths(['24.816.550.300'], ['24.816.550.300'], false).monthsRem).toBeCloseTo(
      12 * (14 * 0.4875 + 0.5 + 0.0625)
    );
  });

  test('a cell with a link that no longer counts says so', () => {
    expect(unmatchedLabel(0)).toBe('');
    expect(
      cellLabel(HOLDING, cell({ basis: 'missed', amount: '0', unmatched_receipts: 1 }))
    ).toContain('1 linked transaction no longer counts');
    expect(cellLabel(HOLDING, cell({ unmatched_receipts: 2 }))).toContain(
      '2 linked transactions no longer count'
    );
  });

  test('a month is a record, a past month before the records, or still open', () => {
    expect(monthPhase({ closed: true, before_records: false })).toBe('received');
    expect(monthPhase({ closed: false, before_records: true })).toBe('before_records');
    expect(monthPhase({ closed: false })).toBe('scheduled');
  });

  test('an open month reads as received once its payments have all arrived', () => {
    expect(monthPhase({ closed: false, before_records: false, receipts: 'all' })).toBe('received');
    expect(monthPhase({ closed: false, before_records: false, receipts: 'some' })).toBe(
      'partly_received'
    );
    expect(monthPhase({ closed: false, before_records: false, receipts: 'none' })).toBe(
      'scheduled'
    );
  });
});

describe('termStatus', () => {
  const term = (patch: Partial<Parameters<typeof termStatus>[0]> = {}) => ({
    purchase_date: '2025-01-01',
    maturity_date: '2027-01-01',
    disposed_on: null,
    status: 'active' as const,
    ...patch,
  });

  test('a running term shows the time left and the share that has passed', () => {
    expect(termStatus(term(), '2026-01-01')).toEqual({ label: '1 year left', percent: 50 });
    expect(termStatus(term(), '2026-10-15')).toEqual({ label: '2 months left', percent: 89 });
    expect(termStatus(term(), '2026-12-31')).toEqual({ label: '1 day left', percent: 99 });
    expect(termStatus(term(), '2027-01-01')).toEqual({ label: 'Matures today', percent: 100 });
    expect(termStatus(term({ maturity_date: '2030-04-01' }), '2027-01-01').label).toBe(
      '3 years 3 months left'
    );
  });

  test('a holding with no end, or already ended, has no progress', () => {
    const today = '2026-06-01';
    const labels = [
      term({ maturity_date: null }),
      term({ maturity_date: '2026-05-31' }),
      term({ disposed_on: '2026-03-05' }),
      term({ maturity_date: null, disposed_on: '2026-03-05' }),
      term({ disposed_on: '2026-09-05' }),
      term({ status: 'closed' }),
      term({ purchase_date: '2026-07-01' }),
    ].map((holding) => termStatus(holding, today));
    expect(labels.map(({ label }) => label)).toEqual([
      'No end date',
      'Matured',
      'Sold',
      'Sold',
      'Will be sold',
      'Account closed',
      'Not started yet',
    ]);
    expect(labels.every(({ percent }) => percent === null)).toBe(true);
  });

  test('the dates name a sale and keep the maturity date of a sold holding', () => {
    const dates = (patch: Parameters<typeof term>[0]) =>
      termDates(term(patch), '2026-06-01').map(({ label, date }) => `${label} ${date}`);
    expect(dates({})).toEqual(['Bought 1 Jan 2025', 'Matures 1 Jan 2027']);
    expect(dates({ maturity_date: null })).toEqual(['Bought 1 Jan 2025']);
    expect(dates({ maturity_date: '2026-05-31' })[1]).toBe('Matured 31 May 2026');
    expect(dates({ disposed_on: '2026-03-05' })).toEqual([
      'Bought 1 Jan 2025',
      'Sold 5 Mar 2026',
      'Matures 1 Jan 2027',
    ]);
    expect(dates({ disposed_on: '2026-09-05' })[1]).toBe('Sale 5 Sep 2026');
  });

  test('a holding bought and matured on the same day does not divide by zero', () => {
    const day = '2026-06-01';
    expect(termStatus(term({ purchase_date: day, maturity_date: day }), day).percent).toBe(100);
  });
});

describe('month summary', () => {
  const BOND: ScheduleHolding = {
    account_id: 'bond',
    instrument_group: 'government_bond',
    principal: '500000000',
    coupon_rate_pct: '6.6',
    frequency: 'semiannual',
    first_payment_date: '2026-04-15',
    purchase_date: '2026-01-10',
    maturity_date: '2030-10-15',
    disposed_on: null,
    purchase_price: null,
    payout_account_id: null,
    status: 'active',
    owner_id: 'ayu',
    payment_day: { day: 15, source: 'terms' },
    last_receipt_date: null,
    payout_account_name: 'Bank A',
    payout_suggestion: null,
    income_on_price_pct: null,
    money_moved_since: false,
    cells: [],
    total: '0',
    total_converted: '0',
    ...HOLDING,
  };
  const due = {
    amount: '16500000',
    expected: '16500000',
    computed: '16500000',
    payment_dates: ['2026-04-15'],
  };

  test('bars are proportional from zero to the largest month', () => {
    const amounts = (...values: Array<string | null>) => values.map((amount) => ({ amount }));
    expect(monthBarHeights(amounts('200', '1', null, '0', '100'))).toEqual([100, 0.5, 0, 0, 50]);
    expect(monthBarHeights(amounts(null, '0'))).toEqual([0, 0]);
  });

  test('a month outside the holding reads apart from a held month with no payment', () => {
    expect(monthState(cell({ held: false }))).toBe('not_held');
    expect(monthState(cell({}))).toBe('empty');
    expect(monthState(cell({ held: false, basis: 'received', amount: '1' }))).toBe('received');
  });

  const text = (lines: MonthLine[]) =>
    lines.map(({ kind, before, strong, after }) => `${kind}: ${before}${strong}${after}`);
  const shown = (patch: Partial<ScheduleCell>, landedIn: string[] = [], holding = BOND) =>
    text(monthLines(holding, cell({ ...due, ...patch }), landedIn, '2026-04-01'));
  const expected = { basis: 'scheduled' as const, estimated_date: '2026-04-15' };
  const DEPOSIT: ScheduleHolding = { ...BOND, instrument_group: 'time_deposit' };
  const MANUAL: ScheduleHolding = { ...BOND, frequency: 'manual', coupon_rate_pct: null };

  test('an expected payment says when and into which account, each once', () => {
    expect(shown(expected)).toEqual(['expected: Expected around 15 Apr 2026', 'into: Into Bank A']);
    expect(shown({ ...expected, estimated_date: null })[0]).toBe('expected: Expected this month');
    expect(shown({ ...expected, payment_dates: ['2026-04-15', '2026-04-25'] })[1]).toBe(
      'note: 2 payments, due 15 Apr 2026 and 25 Apr 2026'
    );
    expect(
      shown({ ...expected, estimated_date_source: 'last_receipt' }, [], {
        ...BOND,
        last_receipt_date: '2026-03-18',
      })[0]
    ).toBe('expected: Expected around 15 Apr 2026, going by the last payment, 18 Mar 2026');
  });

  test('a received payment names where it landed, and the expected amount only when it differs', () => {
    const received = { basis: 'received' as const, received_date: '2026-04-16' };
    const landed = ['received: Received on 16 Apr 2026', 'into: Into Bank B'];
    expect(shown(received, ['Bank B'])).toEqual(landed);
    expect(shown({ ...received, amount: '15000000' }, ['Bank B'])).toEqual([
      ...landed,
      'note: Rp16.500.000 was expected.',
    ]);
    expect(shown({ ...received, expected: null })).toContain(
      'note: Nothing was expected this month.'
    );
    expect(shown({ ...received, override: '17000000', expected: '17000000' })).toContain(
      'changed: You had entered Rp17.000.000. By the coupon rate it is Rp16.500.000.'
    );
  });

  test('a missed payment says what was expected and how to settle it', () => {
    expect(shown({ basis: 'missed', amount: '0' })).toEqual([
      'missed: Rp16.500.000 was expected. The month counts as zero until you link a payment.',
    ]);
  });

  test('a changed amount shows the one it replaced; an entered one replaced nothing', () => {
    const changed = { ...expected, basis: 'override' as const, override: '17000000' };
    expect(shown(changed).at(-1)).toBe(
      'changed: You changed this amount. By the coupon rate it is Rp16.500.000.'
    );
    expect(shown(changed, [], DEPOSIT).at(-1)).toContain('By the interest rate');
    expect(shown({ ...changed, computed: null }, [], MANUAL)).toHaveLength(2);
    expect(shown({ ...changed, amount: '0', override: '0' })[0]).toBe(
      'expected: No payment expected'
    );
  });

  test('the last month says what comes back, in the words of the holding', () => {
    const last = { ...expected, matures: true };
    expect(shown(last).at(-1)).toContain('The bond ends this month. Its face value comes back');
    expect(shown(last, [], DEPOSIT).at(-1)).toContain('The amount placed comes back');
    const ended = { ...BOND, maturity_date: '2026-03-31' };
    expect(shown(last, [], ended).at(-1)).toContain('The bond ended this month.');
  });

  test('a month without a payment has nothing to say', () => {
    expect(text(monthLines(BOND, cell({}), [], '2026-04-01'))).toEqual([]);
  });

  test('the payment day and account move to the facts when the month does not name them', () => {
    const labels = (patch: Partial<ScheduleCell>, landedIn: string[] = []) => {
      const month = cell({ ...due, ...patch });
      return paymentFacts(BOND, month, monthLines(BOND, month, landedIn, '2026-04-01')).map(
        ({ label, value, note }) => `${label}: ${value}${note && ` (${note})`}`
      );
    };
    const pays = 'Pays: Every 6 months (first on 15 Apr 2026)';
    expect(labels(expected)).toEqual([pays]);
    expect(labels({ basis: 'received' }, ['Bank A'])).toEqual([pays, 'Payment day: Around day 15']);
    expect(labels({ basis: 'received' }, ['Bank B'])).toContain('Pays into: Bank A');
  });

  test('what is not set says so, with the account payments went to so far', () => {
    const facts = paymentFacts(
      {
        ...MANUAL,
        payment_day: null,
        payout_account_name: null,
        payout_suggestion: { id: 'b', name: 'Bank B' },
      },
      undefined,
      []
    );
    expect(facts.map(({ value }) => value)).toEqual([
      'Amounts you enter',
      'Not set',
      'Not known yet',
    ]);
    expect(facts[1]!.note).toBe('payments so far went to Bank B');
  });

  test('bar amounts show only where they cannot touch the next one', () => {
    const year = (...paying: number[]) =>
      Array.from({ length: 12 }, (_, index) =>
        cell(paying.includes(index) ? { ...due, basis: 'scheduled' } : {})
      );
    expect(barAmountsFit(year(3, 9))).toBe('always');
    expect(barAmountsFit(year(3))).toBe('always');
    expect(barAmountsFit(year(0, 2, 4))).toBe('wide');
    expect(barAmountsFit(year(3, 4))).toBe('never');
  });

  test('a manual amount is entered, any other hand amount is a change', () => {
    expect(monthStateLabel('override', 'manual')).toBe('Entered by you');
    expect(monthStateLabel('override', 'semiannual')).toBe('Changed by you');
    expect(monthStateLabel('scheduled', 'manual')).toBe('Expected');
  });

  test('a short amount stays exact until it is too long for a bar', () => {
    expect(shortAmount('242.50', 'USD')).toBe('242.50');
    expect(shortAmount('16500000', 'IDR')).toBe('16,5\u00a0jt');
  });
});
