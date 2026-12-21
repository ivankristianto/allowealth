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
      billsFrom: '2030-12-21',
    });
    expect(statement.bills).toMatchObject([
      { statementDate: '2031-01-17', paid: '0.00', remaining: '300.00', status: 'unpaid' },
    ]);
  });
});
