import { describe, expect, it } from 'bun:test';
import {
  buildCardStatement,
  cycleClosingIn,
  cycleContaining,
  isStatementDate,
  type CardCharge,
  type CardTerms,
} from './card-cycles';

const midMonth: CardTerms = { statementDay: 17, dueDay: 2 };
const monthEnd: CardTerms = { statementDay: 31, dueDay: 25 };

const charge = (date: string, amount: string): CardCharge => ({ date, amount, kind: 'charge' });
const credit = (date: string, amount: string): CardCharge => ({ date, amount, kind: 'credit' });

describe('cycle boundaries', () => {
  it('runs from the day after the last statement to the statement day, inclusive', () => {
    expect(cycleClosingIn('2030-03', midMonth)).toEqual({
      startDate: '2030-02-18',
      statementDate: '2030-03-17',
      dueDate: '2030-04-02',
    });
  });

  it('puts a purchase on the statement day in the closing cycle and the next day in the next', () => {
    expect(cycleContaining('2030-03-17', midMonth).statementDate).toBe('2030-03-17');
    expect(cycleContaining('2030-03-18', midMonth).statementDate).toBe('2030-04-17');
  });

  it('rolls a purchase late in December into January', () => {
    expect(cycleContaining('2030-12-20', midMonth)).toEqual({
      startDate: '2030-12-18',
      statementDate: '2031-01-17',
      dueDate: '2031-02-02',
    });
  });
});

describe('month-end statement days', () => {
  it('closes a day-31 statement on the last day of February', () => {
    expect(cycleClosingIn('2030-02', monthEnd)).toEqual({
      startDate: '2030-02-01',
      statementDate: '2030-02-28',
      dueDate: '2030-03-25',
    });
    expect(cycleClosingIn('2032-02', monthEnd).statementDate).toBe('2032-02-29');
  });

  it('starts March the day after the February statement', () => {
    expect(cycleClosingIn('2030-03', monthEnd).startDate).toBe('2030-03-01');
    expect(isStatementDate('2030-02-28', monthEnd)).toBe(true);
    expect(isStatementDate('2030-02-27', monthEnd)).toBe(false);
  });

  it('clamps a day-31 due date in a 30-day month', () => {
    expect(cycleClosingIn('2030-03', { statementDay: 5, dueDay: 31 }).dueDate).toBe('2030-03-31');
    expect(cycleClosingIn('2030-04', { statementDay: 5, dueDay: 31 }).dueDate).toBe('2030-04-30');
  });
});

describe('due day', () => {
  it('falls in the next month when the due day is before the statement day', () => {
    expect(cycleClosingIn('2030-05', { statementDay: 20, dueDay: 8 }).dueDate).toBe('2030-06-08');
  });

  it('falls in the same month when the due day is after the statement day', () => {
    expect(cycleClosingIn('2030-05', { statementDay: 5, dueDay: 25 }).dueDate).toBe('2030-05-25');
  });

  it('moves a due date that clamps onto the statement date into the next month', () => {
    expect(cycleClosingIn('2030-04', { statementDay: 30, dueDay: 31 })).toMatchObject({
      statementDate: '2030-04-30',
      dueDate: '2030-05-31',
    });
    expect(cycleClosingIn('2030-02', { statementDay: 29, dueDay: 31 })).toMatchObject({
      statementDate: '2030-02-28',
      dueDate: '2030-03-31',
    });
    expect(cycleClosingIn('2030-03', { statementDay: 29, dueDay: 31 }).dueDate).toBe('2030-03-31');
  });

  it('falls in the next month when the due day equals the statement day', () => {
    expect(cycleClosingIn('2030-05', { statementDay: 10, dueDay: 10 }).dueDate).toBe('2030-06-10');
  });
});

describe('buildCardStatement', () => {
  const charges = [
    charge('2030-02-20', '150000.10'),
    charge('2030-03-17', '49999.95'),
    credit('2030-03-01', '20000.05'),
    charge('2030-03-18', '75000'),
    charge('2030-04-02', '12.5'),
  ];

  it('totals the closed cycle with decimal precision and keeps the open cycle separate', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-04-05',
      charges,
      payments: [],
    });
    expect(statement.bills).toHaveLength(1);
    expect(statement.bills[0]).toMatchObject({
      statementDate: '2030-03-17',
      dueDate: '2030-04-02',
      total: '180000.00',
      paid: '0.00',
      remaining: '180000.00',
      status: 'unpaid',
    });
    expect(statement.openCycle).toMatchObject({
      statementDate: '2030-04-17',
      total: '75012.50',
    });
  });

  it('keeps the cycle open on its statement day', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-03-17',
      charges,
      payments: [],
    });
    expect(statement.bills).toEqual([]);
    expect(statement.openCycle.statementDate).toBe('2030-03-17');
    expect(statement.openCycle.total).toBe('180000.00');
  });

  it('shows what is left after a partial payment for the cycle', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-04-05',
      charges,
      payments: [{ date: '2030-03-25', amount: '100000.01', statementDate: '2030-03-17' }],
    });
    expect(statement.bills[0]).toMatchObject({
      paid: '100000.01',
      remaining: '79999.99',
      status: 'partial',
    });
  });

  it('pays a named cycle first and sends the rest to the oldest open bill', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-05-20',
      charges: [charge('2030-03-10', '100'), charge('2030-04-10', '200')],
      payments: [
        { date: '2030-04-20', amount: '250', statementDate: '2030-04-17' },
        { date: '2030-04-21', amount: '30', statementDate: null },
      ],
    });
    expect(
      statement.bills.map((bill) => [bill.statementDate, bill.paid, bill.remaining, bill.status])
    ).toEqual([
      ['2030-03-17', '80.00', '20.00', 'partial'],
      ['2030-04-17', '200.00', '0.00', 'paid'],
    ]);
  });

  it('leaves cycles with no spending, or only refunds, without a bill', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-06-01',
      charges: [credit('2030-04-01', '10')],
      payments: [],
    });
    expect(statement.bills).toEqual([]);
  });

  it('works in whole units for zero-decimal currencies', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-04-05',
      charges: [charge('2030-03-01', '1200'), charge('2030-03-02', '800')],
      payments: [{ date: '2030-03-20', amount: '500', statementDate: null }],
    });
    expect(statement.bills[0]).toMatchObject({
      total: '2000.00',
      remaining: '1500.00',
    });
  });

  it('makes no bill for cycles that closed before the card terms were set', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-05-20',
      charges: [charge('2030-03-10', '100'), charge('2030-04-10', '200')],
      payments: [],
      billsFrom: '2030-04-01',
    });
    expect(statement.bills.map((bill) => bill.statementDate)).toEqual(['2030-04-17']);
  });

  it('does not let a payment for a statement before billsFrom settle a later bill', () => {
    const statement = buildCardStatement({
      terms: midMonth,
      todayIso: '2031-01-20',
      charges: [charge('2030-12-10', '500'), charge('2031-01-05', '300')],
      payments: [{ date: '2031-01-02', amount: '500', statementDate: null }],
      owedBefore: '500',
      billsFrom: '2030-12-21',
    });
    expect(statement.bills).toMatchObject([
      { statementDate: '2031-01-17', paid: '0.00', remaining: '300.00', status: 'unpaid' },
    ]);
  });
});

describe('payments in any order', () => {
  const marchAndApril = [charge('2030-03-10', '500'), charge('2030-04-10', '300')];
  const pay = (date: string, amount: string, statementDate: string | null = null) => ({
    date,
    amount,
    statementDate,
  });
  const settle = (
    payments: ReturnType<typeof pay>[],
    options: { todayIso?: string; charges?: CardCharge[]; owedBefore?: string } = {}
  ) => {
    const { bills, openCycle } = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-04-20',
      charges: marchAndApril,
      payments,
      lookbackCycles: 2,
      ...options,
    });
    return {
      bills: bills.map((bill) => `${bill.statementDate} ${bill.remaining} ${bill.status}`),
      open: `${openCycle.total} spent, ${openCycle.paid} paid`,
    };
  };

  for (const [when, date] of [
    ['before', '2030-03-16'],
    ['on', '2030-03-17'],
    ['after', '2030-03-18'],
  ] as const) {
    it(`lowers the March bill by a payment ${when} the statement day`, () => {
      expect(settle([pay(date, '200')]).bills).toEqual([
        '2030-03-17 300.00 partial',
        '2030-04-17 300.00 unpaid',
      ]);
    });
  }

  it('carries what is left of a large payment to the next bill', () => {
    expect(settle([pay('2030-03-20', '600')]).bills).toEqual([
      '2030-03-17 0.00 paid',
      '2030-04-17 200.00 partial',
    ]);
  });

  it('carries it into the cycle that is still open', () => {
    const result = settle([pay('2030-03-20', '600')], { todayIso: '2030-04-12' });
    expect(result).toEqual({
      bills: ['2030-03-17 0.00 paid'],
      open: '300.00 spent, 100.00 paid',
    });
  });

  it('waits for purchases when nothing is owed yet', () => {
    expect(settle([pay('2030-03-20', '900')]).open).toBe('0.00 spent, 0.00 paid');
    expect(
      settle([pay('2030-03-20', '900')], {
        charges: [...marchAndApril, charge('2030-04-19', '250')],
      }).open
    ).toBe('250.00 spent, 100.00 paid');
  });

  it('adds part payments before and after the statement day once each', () => {
    expect(
      settle([
        pay('2030-03-12', '100'),
        pay('2030-03-17', '150'),
        pay('2030-03-25', '200', '2030-03-17'),
      ]).bills
    ).toEqual(['2030-03-17 50.00 partial', '2030-04-17 300.00 unpaid']);
  });

  it('pays the older of two open bills first, and a named bill before it', () => {
    expect(settle([pay('2030-04-19', '550')]).bills).toEqual([
      '2030-03-17 0.00 paid',
      '2030-04-17 250.00 partial',
    ]);
    expect(settle([pay('2030-04-19', '300', '2030-04-17')]).bills).toEqual([
      '2030-03-17 500.00 unpaid',
      '2030-04-17 0.00 paid',
    ]);
  });

  it('gives Pay and a plain transfer the same result when one bill is open', () => {
    const named = settle([pay('2030-03-20', '600', '2030-03-17')]);
    expect(named).toEqual(settle([pay('2030-03-20', '600')]));
  });

  it('keeps a payment for a bill older than the list away from the next bill', () => {
    const owedBefore = '400';
    expect(settle([pay('2030-02-20', '400')], { owedBefore }).bills[0]).toBe(
      '2030-03-17 500.00 unpaid'
    );
    expect(settle([pay('2030-02-20', '450')], { owedBefore }).bills[0]).toBe(
      '2030-03-17 450.00 partial'
    );
    expect(settle([pay('2030-03-20', '400', '2030-02-17')], { owedBefore }).bills[0]).toBe(
      '2030-03-17 500.00 unpaid'
    );
  });

  it('uses money the bank owed before the first bill', () => {
    expect(settle([], { owedBefore: '-120' }).bills[0]).toBe('2030-03-17 380.00 partial');
  });

  it('carries a refund larger than the spending of its cycle to the next bill', () => {
    const charges = [credit('2030-03-10', '80'), charge('2030-04-10', '300')];
    expect(settle([], { charges }).bills).toEqual(['2030-04-17 220.00 partial']);
  });

  it('never asks for more than is owed on the card', () => {
    const charges = [charge('2030-03-10', '500'), credit('2030-04-02', '500')];
    const ask = (todayIso: string, owedNow: string, given = charges) => {
      const { bills } = buildCardStatement({
        terms: midMonth,
        todayIso,
        charges: given,
        payments: [],
        owedNow,
      });
      return bills.map((bill) => bill.remaining);
    };
    expect(ask('2030-04-05', '0')).toEqual(['0.00']);
    expect(ask('2030-04-05', '200', [charge('2030-03-10', '500')])).toEqual(['200.00']);
    expect(ask('2030-04-05', '900', [charge('2030-03-10', '500')])).toEqual(['500.00']);
  });

  it('never counts more than was paid', () => {
    const payments = [
      pay('2030-03-01', '130'),
      pay('2030-03-17', '70', null),
      pay('2030-04-02', '90', '2030-03-17'),
      pay('2030-04-18', '60'),
    ];
    const { bills, openCycle } = buildCardStatement({
      terms: midMonth,
      todayIso: '2030-04-20',
      charges: marchAndApril,
      payments,
    });
    const counted = bills.reduce((sum, bill) => sum + Number(bill.paid), Number(openCycle.paid));
    expect(counted).toBe(350);
  });
});
