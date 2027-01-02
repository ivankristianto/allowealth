import { describe, expect, test } from 'bun:test';
import { toDecimal } from './money';
import { monthRange } from './months';
import {
  buildHoldingYear,
  computePayments,
  estimatePaymentDate,
  incomeOnPrice,
  isBeforeRecords,
  isMonthClosed,
  paymentDayBasis,
  resolveCell,
  type HoldingYearInput,
  type RateStep,
  type ScheduleTerms,
} from './schedule';

const BOND: ScheduleTerms = {
  instrument_group: 'government_bond',
  principal: '500000000',
  coupon_rate_pct: '6.6',
  frequency: 'semiannual',
  first_payment_date: '2025-04-17',
  purchase_date: '2025-01-10',
  maturity_date: '2030-10-17',
  disposed_on: null,
};

// Jan to Nov 2026 are closed, as on a workspace backfilled through November
const closedThroughNov2026 = (month: string) =>
  isMonthClosed(month, { current: '2026-12', first: '2026-01', last: '2026-11' });

function year(
  overrides: Partial<HoldingYearInput> & { terms: ScheduleTerms },
  yearNumber = 2026
): ReturnType<typeof buildHoldingYear> {
  return buildHoldingYear({
    year: yearNumber,
    currency: 'IDR',
    reportCurrency: 'IDR',
    steps: [],
    overrides: new Map(),
    receipts: new Map(),
    isClosed: closedThroughNov2026,
    storedRate: () => null,
    assumedRate: null,
    ...overrides,
  });
}

const shown = (cells: ReturnType<typeof buildHoldingYear>) =>
  Object.fromEntries(
    cells
      .filter((cell) => cell.amount !== null)
      .map((cell) => [cell.month.slice(5), `${cell.basis}:${cell.amount!.toFixed()}`])
  );

describe('computePayments', () => {
  test('a semiannual bond pays principal × rate ÷ 2 on the anchor day', () => {
    const payments = computePayments(BOND, [], 'IDR', '2026-12-31');
    expect(payments.map((payment) => [payment.date, payment.amount.toFixed()])).toEqual([
      ['2025-04-17', '16500000'],
      ['2025-10-17', '16500000'],
      ['2026-04-17', '16500000'],
      ['2026-10-17', '16500000'],
    ]);
  });

  test('keeps only dates after purchase and up to maturity', () => {
    const terms = { ...BOND, purchase_date: '2025-06-01', maturity_date: '2026-04-17' };
    expect(computePayments(terms, [], 'IDR', '2027-12-31').map((payment) => payment.date)).toEqual([
      '2025-10-17',
      '2026-04-17',
    ]);
  });

  test('clamps a month-end anchor to short months without drifting', () => {
    const terms: ScheduleTerms = {
      ...BOND,
      frequency: 'monthly',
      first_payment_date: '2026-01-31',
      purchase_date: '2026-01-01',
      maturity_date: '2026-04-30',
    };
    expect(computePayments(terms, [], 'IDR', '2026-12-31').map((payment) => payment.date)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  test('a rate step on a coupon date reprices the period that starts there', () => {
    const terms: ScheduleTerms = {
      ...BOND,
      principal: '200000000',
      coupon_rate_pct: '6',
      frequency: 'monthly',
      first_payment_date: '2026-01-09',
      purchase_date: '2025-12-01',
      maturity_date: '2026-05-09',
    };
    const payments = computePayments(
      terms,
      [{ effective_from: '2026-03-09', rate_pct: '6.6' }],
      'IDR',
      '2026-12-31'
    );
    // The March coupon accrued from 9 February at 6%; the step starts with the next period
    expect(payments.map((payment) => payment.amount.toFixed())).toEqual([
      '1000000',
      '1000000',
      '1000000',
      '1100000',
      '1100000',
    ]);
  });

  test('a rate step inside a bond period splits the coupon by days', () => {
    const terms: ScheduleTerms = {
      ...BOND,
      principal: '200000000',
      coupon_rate_pct: '6',
      frequency: 'monthly',
      first_payment_date: '2026-01-09',
      purchase_date: '2025-12-01',
      maturity_date: '2026-03-09',
    };
    const payments = computePayments(
      terms,
      [{ effective_from: '2026-02-23', rate_pct: '6.6' }],
      'IDR',
      '2026-12-31'
    );
    // 9 Feb to 9 Mar is 28 days: 14 at 6% (500,000) and 14 at 6.6% (550,000)
    expect(payments.map((payment) => [payment.date, payment.amount.toFixed()])).toEqual([
      ['2026-01-09', '1000000'],
      ['2026-02-09', '1000000'],
      ['2026-03-09', '1050000'],
    ]);
    expect(payments[2]!.rate_pct).toBe('6.6');
  });

  test('a rate step inside a deposit term applies from its own day only', () => {
    // 73,000,000 at 4% is 8,000 a day; at 8% it is 16,000 a day
    const deposit: ScheduleTerms = {
      instrument_group: 'time_deposit',
      principal: '73000000',
      coupon_rate_pct: '4',
      frequency: 'at_maturity',
      first_payment_date: null,
      purchase_date: '2026-01-04',
      maturity_date: '2027-01-04',
      disposed_on: null,
    };
    const payments = computePayments(
      deposit,
      [{ effective_from: '2027-01-03', rate_pct: '8' }],
      'IDR',
      '2027-12-31'
    );
    // 364 days at 8,000 and the last day at 16,000, not a full year at 8%
    expect(payments.map((payment) => payment.amount.toFixed())).toEqual(['2928000']);
  });

  test('a bond that matures off its payment cycle pays the last short period at maturity', () => {
    // 100,000,000 at 7.3% is 1,825,000 a quarter and 20,000 a day
    const terms: ScheduleTerms = {
      ...BOND,
      instrument_group: 'corporate_bond',
      principal: '100000000',
      coupon_rate_pct: '7.3',
      frequency: 'quarterly',
      first_payment_date: '2026-03-09',
      purchase_date: '2026-01-05',
      maturity_date: '2026-09-23',
    };
    const pay = (value: ScheduleTerms) =>
      computePayments(value, [], 'IDR', '2027-12-31').map((payment) => [
        payment.date,
        payment.amount.toFixed(),
      ]);
    expect(pay(terms)).toEqual([
      ['2026-03-09', '1825000'],
      ['2026-06-09', '1825000'],
      ['2026-09-09', '1825000'],
      ['2026-09-23', '280000'],
    ]);
    // Sold before maturity: the buyer gets the running coupon, so no short period
    expect(pay({ ...terms, disposed_on: '2026-09-16' })).toHaveLength(3);
    // On the cycle: nothing extra
    expect(pay({ ...terms, maturity_date: '2026-09-09' })).toHaveLength(3);
  });

  test('a monthly deposit that matures after its interest day pays the last days too', () => {
    // 73,000,000 at 5% is 10,000 a day
    const deposit: ScheduleTerms = {
      instrument_group: 'time_deposit',
      principal: '73000000',
      coupon_rate_pct: '5',
      frequency: 'monthly',
      first_payment_date: '2026-02-14',
      purchase_date: '2026-01-14',
      maturity_date: '2026-04-19',
      disposed_on: null,
    };
    const cells = year({ terms: deposit, isClosed: () => false });
    expect(shown(cells)).toEqual({
      '02': 'scheduled:310000',
      '03': 'scheduled:280000',
      '04': 'scheduled:360000',
    });
    expect(cells[3]!.payment_dates).toEqual(['2026-04-14', '2026-04-19']);
  });

  test('a deposit paid at maturity accrues actual days over 365', () => {
    const deposit: ScheduleTerms = {
      instrument_group: 'time_deposit',
      principal: '100000000',
      coupon_rate_pct: '5',
      frequency: 'at_maturity',
      first_payment_date: null,
      purchase_date: '2026-03-16',
      maturity_date: '2026-06-16',
      disposed_on: null,
    };
    // 92 days: 100,000,000 × 5% × 92 ÷ 365 = 1,260,273.97
    expect(computePayments(deposit, [], 'IDR', '2026-12-31')).toEqual([
      { date: '2026-06-16', amount: toDecimal('1260274'), rate_pct: '5' },
    ]);
  });

  test('a deposit paid after maturity keeps the interest and moves the date', () => {
    const deposit: ScheduleTerms = {
      instrument_group: 'time_deposit',
      principal: '100000000',
      coupon_rate_pct: '5',
      frequency: 'at_maturity',
      first_payment_date: '2026-07-02',
      purchase_date: '2026-03-16',
      maturity_date: '2026-06-16',
      disposed_on: null,
    };
    expect(computePayments(deposit, [], 'IDR', '2026-12-31')).toEqual([
      { date: '2026-07-02', amount: toDecimal('1260274'), rate_pct: '5' },
    ]);
  });

  test('a deposit with monthly interest counts the days of each period', () => {
    const deposit: ScheduleTerms = {
      instrument_group: 'time_deposit',
      principal: '73000000',
      coupon_rate_pct: '5',
      frequency: 'monthly',
      first_payment_date: '2026-02-01',
      purchase_date: '2026-01-01',
      maturity_date: '2026-04-01',
      disposed_on: null,
    };
    // 31, 28 and 31 days at 10,000 a day
    expect(
      computePayments(deposit, [], 'IDR', '2026-12-31').map((payment) => payment.amount.toFixed())
    ).toEqual(['310000', '280000', '310000']);
  });

  test('a manual holding computes nothing', () => {
    const manual = { ...BOND, frequency: 'manual' as const, coupon_rate_pct: null };
    expect(computePayments(manual, [], 'IDR', '2030-12-31')).toEqual([]);
  });

  test('USD coupons round to cents', () => {
    const usd = { ...BOND, principal: '40000', coupon_rate_pct: '4.8' };
    expect(computePayments(usd, [], 'USD', '2025-04-30')[0]!.amount.toFixed(2)).toBe('960.00');
  });
});

describe('isMonthClosed', () => {
  const recorded = { current: '2027-01', first: '2026-01', last: '2026-11' };

  test('a finished month with records in it or after it is closed', () => {
    expect(isMonthClosed('2026-04', recorded)).toBe(true);
    expect(isMonthClosed('2026-11', recorded)).toBe(true);
  });

  test('a finished month that is not backfilled yet stays open', () => {
    expect(isMonthClosed('2026-12', recorded)).toBe(false);
  });

  test('the current month, future months and months before any record are open', () => {
    expect(isMonthClosed('2027-01', recorded)).toBe(false);
    expect(isMonthClosed('2027-06', recorded)).toBe(false);
    expect(isMonthClosed('2025-12', recorded)).toBe(false);
  });

  test('a workspace with no transactions has no closed month', () => {
    expect(isMonthClosed('2020-01', { current: '2027-01', first: null, last: null })).toBe(false);
  });
});

describe('resolveCell', () => {
  const amount = (value: string | null) => (value === null ? null : toDecimal(value));
  const resolve = (
    closed: boolean,
    computed: string | null,
    override: string | null,
    received: string | null
  ) => {
    const cell = resolveCell({
      closed,
      computed: amount(computed),
      override: amount(override),
      received: amount(received),
    });
    return `${cell.basis}:${cell.amount?.toFixed() ?? '-'}`;
  };

  test('closed month with a receipt shows the receipt, never receipt plus schedule', () => {
    expect(resolve(true, '2100000', null, '700000')).toBe('received:700000');
    expect(resolve(true, '2100000', '900000', '700000')).toBe('received:700000');
  });

  test('closed month with nothing received counts zero and is flagged', () => {
    expect(resolve(true, '2100000', null, null)).toBe('missed:0');
    expect(resolve(true, null, '500000', null)).toBe('missed:0');
  });

  test('closed month with nothing expected is empty', () => {
    expect(resolve(true, null, null, null)).toBe('empty:-');
    expect(resolve(true, null, '0', null)).toBe('empty:-');
  });

  test('open month shows the override, else the computed amount', () => {
    expect(resolve(false, '2100000', null, null)).toBe('scheduled:2100000');
    expect(resolve(false, '2100000', '700000', null)).toBe('override:700000');
    expect(resolve(false, '2100000', '0', null)).toBe('override:0');
    expect(resolve(false, null, null, null)).toBe('empty:-');
  });

  test('open month with an early receipt shows the receipt', () => {
    expect(resolve(false, '2100000', '700000', '2050000')).toBe('received:2050000');
  });
});

describe('buildHoldingYear', () => {
  test('regular coupon: received in a closed month, scheduled in an open one', () => {
    const cells = year({ terms: BOND, receipts: new Map([['2026-04', '16500000']]) });
    expect(shown(cells)).toEqual({ '04': 'received:16500000', '10': 'missed:0' });
    expect(shown(year({ terms: BOND }, 2027))).toEqual({
      '04': 'scheduled:16500000',
      '10': 'scheduled:16500000',
    });
  });

  test('irregular first coupon: the receipt shows in a closed month, an override in an open one', () => {
    const terms: ScheduleTerms = {
      instrument_group: 'corporate_bond',
      principal: '100000000',
      coupon_rate_pct: '8.4',
      frequency: 'quarterly',
      first_payment_date: '2026-02-20',
      purchase_date: '2026-01-20',
      maturity_date: '2029-02-20',
      disposed_on: null,
    };
    const closed = year({ terms, receipts: new Map([['2026-02', '700000']]) });
    expect(closed[1]).toMatchObject({ basis: 'received' });
    expect(closed[1]!.amount!.toFixed()).toBe('700000');
    expect(closed[1]!.expected!.toFixed()).toBe('2100000');

    const open = year(
      {
        terms: { ...terms, first_payment_date: '2027-02-20', purchase_date: '2027-01-20' },
        overrides: new Map([['2027-02', '700000']]),
        isClosed: () => false,
      },
      2027
    );
    expect(shown(open)).toEqual({
      '02': 'override:700000',
      '05': 'scheduled:2100000',
      '08': 'scheduled:2100000',
      '11': 'scheduled:2100000',
    });
  });

  test('irregular last coupon is an override on the final month', () => {
    const terms = { ...BOND, maturity_date: '2027-04-17' };
    const cells = year({ terms, overrides: new Map([['2027-04', '17100000']]) }, 2027);
    expect(shown(cells)).toEqual({ '04': 'override:17100000' });
    expect(cells[3]).toMatchObject({ matures: true, held: true });
    expect(cells[4]).toMatchObject({ held: false, basis: 'empty' });
  });

  test('a quarterly row with four different amounts is typed, and empty months stay empty', () => {
    const manual: ScheduleTerms = {
      instrument_group: 'corporate_bond',
      principal: '130000000',
      coupon_rate_pct: null,
      frequency: 'manual',
      first_payment_date: null,
      purchase_date: '2025-03-14',
      maturity_date: '2035-03-14',
      disposed_on: null,
    };
    const cells = year(
      {
        terms: manual,
        overrides: new Map([
          ['2027-02', '2150000'],
          ['2027-05', '2187000'],
          ['2027-08', '2351000'],
          ['2027-11', '2764000'],
        ]),
      },
      2027
    );
    expect(shown(cells)).toEqual({
      '02': 'override:2150000',
      '05': 'override:2187000',
      '08': 'override:2351000',
      '11': 'override:2764000',
    });
    expect(cells.every((cell) => cell.held)).toBe(true);
  });

  test('a holding with no payout yet is held from its purchase month and empty until it pays', () => {
    const terms = {
      ...BOND,
      purchase_date: '2026-12-03',
      first_payment_date: '2027-05-18',
      maturity_date: '2033-11-18',
    };
    const cells = year({ terms });
    expect(cells.map((cell) => cell.held)).toEqual([...Array(11).fill(false), true]);
    expect(shown(cells)).toEqual({});
    expect(shown(year({ terms }, 2027))).toEqual({
      '05': 'scheduled:16500000',
      '11': 'scheduled:16500000',
    });
  });

  test('mid-year start and end: cells exist only while held', () => {
    const terms: ScheduleTerms = {
      ...BOND,
      frequency: 'monthly',
      principal: '120000000',
      coupon_rate_pct: '6',
      purchase_date: '2027-03-05',
      first_payment_date: '2027-04-10',
      maturity_date: '2027-08-10',
    };
    const cells = year({ terms }, 2027);
    expect(cells.filter((cell) => cell.held).map((cell) => cell.month.slice(5))).toEqual([
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
    ]);
    expect(Object.keys(shown(cells)).sort()).toEqual(['04', '05', '06', '07', '08']);
  });

  test('USD coupon: received months use the stored rate, scheduled months the assumed rate', () => {
    const usd: ScheduleTerms = {
      ...BOND,
      principal: '40000',
      coupon_rate_pct: '4.8',
      first_payment_date: '2025-01-19',
      purchase_date: '2024-11-01',
      maturity_date: '2050-01-19',
    };
    const fx = {
      currency: 'USD' as const,
      storedRate: (month: string) => (month === '2026-01' ? toDecimal('16250') : null),
      assumedRate: toDecimal('16500'),
    };
    const closed = year({ terms: usd, ...fx, receipts: new Map([['2026-01', '960.00']]) });
    expect(closed[0]).toMatchObject({ basis: 'received' });
    expect(closed[0]!.amount!.toFixed(2)).toBe('960.00');
    expect(closed[0]!.converted!.toFixed()).toBe('15600000');
    expect(closed[0]!.fx_rate!.toFixed()).toBe('16250');

    const open = year({ terms: usd, ...fx }, 2027);
    expect(open[6]).toMatchObject({ basis: 'scheduled' });
    expect(open[6]!.amount!.toFixed(2)).toBe('960.00');
    expect(open[6]!.converted!.toFixed()).toBe('15840000');
  });

  test('a USD cell with no known rate keeps its amount and has no converted value', () => {
    const usd = { ...BOND, principal: '40000', coupon_rate_pct: '4.8' };
    const cells = year({ terms: usd, currency: 'USD' }, 2027);
    expect(cells[3]!.amount!.toFixed(2)).toBe('960.00');
    expect(cells[3]!.converted).toBeNull();
  });

  test('missed receipt: the closed month counts zero, and a late receipt shows where it landed', () => {
    const terms: ScheduleTerms = {
      instrument_group: 'corporate_bond',
      principal: '100000000',
      coupon_rate_pct: '8.4',
      frequency: 'quarterly',
      first_payment_date: '2026-02-20',
      purchase_date: '2025-11-20',
      maturity_date: '2029-02-20',
      disposed_on: null,
    };
    const cells = year({
      terms,
      receipts: new Map([
        ['2026-02', '2100000'],
        ['2026-05', '2100000'],
        ['2026-08', '2100000'],
        ['2026-12', '2100000'],
      ]),
    });
    expect(shown(cells)).toEqual({
      '02': 'received:2100000',
      '05': 'received:2100000',
      '08': 'received:2100000',
      '11': 'missed:0',
      '12': 'received:2100000',
    });
    expect(cells[10]!.expected!.toFixed()).toBe('2100000');
  });

  test('a holding sold early stops paying after the sale and keeps earlier receipts', () => {
    const terms = { ...BOND, disposed_on: '2026-08-10' };
    const cells = year({ terms, receipts: new Map([['2026-04', '16500000']]) });
    expect(shown(cells)).toEqual({ '04': 'received:16500000' });
    expect(cells[7]).toMatchObject({ held: true });
    expect(cells[8]).toMatchObject({ held: false });
    expect(cells.some((cell) => cell.matures)).toBe(false);
  });
});

describe('estimatePaymentDate', () => {
  test('the date from the terms wins, and the earliest one when a month has two', () => {
    expect(estimatePaymentDate('2026-12', ['2026-12-12'], '2026-11-10')).toEqual({
      date: '2026-12-12',
      source: 'terms',
    });
    expect(estimatePaymentDate('2026-12', ['2026-12-30', '2026-12-01'], null)?.date).toBe(
      '2026-12-01'
    );
  });

  test('without terms it takes the day of the last receipt', () => {
    expect(estimatePaymentDate('2026-12', [], '2026-09-17')).toEqual({
      date: '2026-12-17',
      source: 'last_receipt',
    });
  });

  test('a day the month does not have becomes its last day', () => {
    expect(estimatePaymentDate('2027-04', [], '2027-01-31')?.date).toBe('2027-04-30');
    expect(estimatePaymentDate('2027-02', [], '2026-12-30')?.date).toBe('2027-02-28');
    expect(estimatePaymentDate('2028-02', [], '2026-12-30')?.date).toBe('2028-02-29');
  });

  test('a weekend is left alone, and nothing known gives no date', () => {
    // 12 Dec 2026 is a Saturday
    expect(estimatePaymentDate('2026-12', ['2026-12-12'], null)?.date).toBe('2026-12-12');
    expect(estimatePaymentDate('2026-12', [], null)).toBeNull();
  });
});

describe('paymentDayBasis', () => {
  test('a repeating holding pays on the day of its first payment date', () => {
    expect(paymentDayBasis(BOND, '2026-10-03')).toEqual({ day: 17, source: 'terms' });
  });

  test('a holding paid at maturity uses its payout date, else its maturity date', () => {
    const deposit = { ...BOND, frequency: 'at_maturity' as const, first_payment_date: null };
    expect(paymentDayBasis(deposit, null)).toEqual({ day: 17, source: 'terms' });
    expect(paymentDayBasis({ ...deposit, first_payment_date: '2030-11-02' }, null)?.day).toBe(2);
  });

  test('a hand-typed holding falls back to its last receipt, else has no day', () => {
    const manual = { ...BOND, frequency: 'manual' as const, coupon_rate_pct: null };
    expect(paymentDayBasis(manual, '2026-11-27')).toEqual({ day: 27, source: 'last_receipt' });
    expect(paymentDayBasis(manual, null)).toBeNull();
  });
});

describe('isBeforeRecords', () => {
  const recorded = { current: '2026-12', first: '2026-07', last: '2026-11' };

  test('only past months from before the first record', () => {
    expect(isBeforeRecords('2026-06', recorded)).toBe(true);
    expect(isBeforeRecords('2025-12', recorded)).toBe(true);
    expect(isBeforeRecords('2026-07', recorded)).toBe(false);
    expect(isBeforeRecords('2026-12', recorded)).toBe(false);
    expect(isMonthClosed('2026-06', recorded)).toBe(false);
  });

  test('a workspace with no records, or one whose records start in the future, has none', () => {
    expect(isBeforeRecords('2026-06', { current: '2026-12', first: null, last: null })).toBe(false);
    expect(
      isBeforeRecords('2027-01', { current: '2026-12', first: '2027-03', last: '2027-03' })
    ).toBe(false);
  });
});

describe('incomeOnPrice', () => {
  const income = (
    terms: Partial<ScheduleTerms> = {},
    {
      purchasePrice = '450000000' as string | null,
      overrides = {} as Record<string, string>,
      steps = [] as RateStep[],
    } = {}
  ) =>
    incomeOnPrice({
      terms: { ...BOND, ...terms },
      steps,
      overrides: new Map(Object.entries(overrides)),
      purchasePrice,
      currency: 'IDR',
      months: monthRange('2027-01', '2027-12'),
    });

  test('is the coupons of the next twelve months over the price paid', () => {
    expect(income()).toBe('7.33');
    expect(income({}, { purchasePrice: '500000000' })).toBe('6.6');
  });

  test('uses a hand-edited month and a later rate', () => {
    expect(income({}, { overrides: { '2027-04': '12000000' } })).toBe('6.33');
    expect(income({}, { steps: [{ effective_from: '2026-10-17', rate_pct: '7.2' }] })).toBe('8');
  });

  test('is left out without a price, and for a deposit or a payment at maturity', () => {
    expect(income({}, { purchasePrice: null })).toBeNull();
    expect(income({ instrument_group: 'time_deposit' })).toBeNull();
    expect(income({ frequency: 'at_maturity' })).toBeNull();
  });

  test('is left out when the next twelve months are not a full year of payments', () => {
    expect(income({ maturity_date: '2027-04-17' })).toBeNull();
    expect(income({ maturity_date: '2027-11-30' })).toBeNull();
    expect(income({ disposed_on: '2027-06-01' })).toBeNull();
    expect(income({ first_payment_date: '2027-08-17' })).toBeNull();
    expect(income({ maturity_date: '2027-10-17' })).toBe('7.33');
    expect(income({ maturity_date: null })).toBe('7.33');
  });

  test('a manual holding needs typed amounts and a year to go', () => {
    const manual = { frequency: 'manual', coupon_rate_pct: null } as const;
    const overrides = { '2027-03': '9000000', '2027-09': '9000000' };
    expect(income(manual)).toBeNull();
    expect(income(manual, { overrides })).toBe('4');
    expect(income({ ...manual, maturity_date: '2027-10-17' }, { overrides })).toBeNull();
  });
});
