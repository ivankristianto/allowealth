import Decimal from 'decimal.js';
import { addMonths, lastDayOfMonth, monthOfDate } from './months';

export interface CardTerms {
  statementDay: number;
  dueDay: number;
}

export interface CardCycle {
  startDate: string;
  statementDate: string;
  dueDate: string;
}

export interface CardCharge {
  date: string;
  amount: string;
  kind: 'charge' | 'credit';
}

export interface CardPayment {
  date: string;
  amount: string;
  statementDate: string | null;
}

export type CardBillStatus = 'unpaid' | 'partial' | 'paid';

export interface CardBill extends CardCycle {
  total: string;
  paid: string;
  remaining: string;
  status: CardBillStatus;
}

export interface CardStatement {
  bills: CardBill[];
  openCycle: CardCycle & { total: string };
}

export const CARD_BILL_LOOKBACK_CYCLES = 12;

function dayInMonth(month: string, day: number): string {
  const last = Number(lastDayOfMonth(month).slice(8));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

function dayAfter(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
export function cycleClosingIn(month: string, terms: CardTerms): CardCycle {
  const statementDate = dayInMonth(month, terms.statementDay);
  const dueThisMonth = dayInMonth(month, terms.dueDay);
  return {
    startDate: dayAfter(dayInMonth(addMonths(month, -1), terms.statementDay)),
    statementDate,
    dueDate:
      dueThisMonth > statementDate ? dueThisMonth : dayInMonth(addMonths(month, 1), terms.dueDay),
  };
}
export function cycleContaining(isoDate: string, terms: CardTerms): CardCycle {
  const month = monthOfDate(isoDate);
  const closingThisMonth = cycleClosingIn(month, terms);
  return isoDate <= closingThisMonth.statementDate
    ? closingThisMonth
    : cycleClosingIn(addMonths(month, 1), terms);
}

export function isStatementDate(isoDate: string, terms: CardTerms): boolean {
  return cycleClosingIn(monthOfDate(isoDate), terms).statementDate === isoDate;
}
export function closedCycles(todayIso: string, terms: CardTerms, count: number): CardCycle[] {
  const openMonth = monthOfDate(cycleContaining(todayIso, terms).statementDate);
  return Array.from({ length: count }, (_, index) =>
    cycleClosingIn(addMonths(openMonth, index - count), terms)
  );
}

function cycleTotal(cycle: CardCycle, charges: CardCharge[]): Decimal {
  return charges
    .filter((charge) => charge.date >= cycle.startDate && charge.date <= cycle.statementDate)
    .reduce(
      (sum, charge) =>
        charge.kind === 'charge' ? sum.plus(charge.amount) : sum.minus(charge.amount),
      new Decimal(0)
    );
}

function allocate(owed: Decimal[], paid: Decimal[], order: number[], amount: Decimal): Decimal {
  let left = amount;
  for (const index of order) {
    if (left.lte(0)) break;
    const room = owed[index]!.minus(paid[index]!);
    if (room.lte(0)) continue;
    const applied = Decimal.min(room, left);
    paid[index] = paid[index]!.plus(applied);
    left = left.minus(applied);
  }
  return left;
}
export function buildCardStatement(input: {
  terms: CardTerms;
  todayIso: string;
  charges: CardCharge[];
  payments: CardPayment[];
  lookbackCycles?: number;
  billsFrom?: string;
}): CardStatement {
  const { terms, todayIso, charges, payments, billsFrom = '' } = input;
  const cycles = closedCycles(
    todayIso,
    terms,
    input.lookbackCycles ?? CARD_BILL_LOOKBACK_CYCLES
  ).filter((cycle) => cycle.statementDate >= billsFrom);
  const owed = cycles.map((cycle) => cycleTotal(cycle, charges));
  const paid = owed.map(() => new Decimal(0));
  const oldestFirst = cycles.map((_, index) => index);

  const ordered = [...payments].sort((a, b) => a.date.localeCompare(b.date));
  const unlinked: Array<{ date: string; amount: Decimal }> = [];
  for (const payment of ordered) {
    const named = cycles.findIndex((cycle) => cycle.statementDate === payment.statementDate);
    const amount = new Decimal(payment.amount);
    const left = named === -1 ? amount : allocate(owed, paid, [named], amount);
    unlinked.push({ date: payment.date, amount: left });
  }
  for (const payment of unlinked) {
    const closedByThen = oldestFirst.filter((index) => cycles[index]!.statementDate < payment.date);
    allocate(owed, paid, closedByThen, payment.amount);
  }

  const bills = cycles.flatMap((cycle, index): CardBill[] => {
    const total = owed[index]!;
    if (total.lte(0)) return [];
    const remaining = total.minus(paid[index]!);
    const status: CardBillStatus = remaining.lte(0)
      ? 'paid'
      : paid[index]!.gt(0)
        ? 'partial'
        : 'unpaid';
    return [
      {
        ...cycle,
        total: total.toFixed(2),
        paid: paid[index]!.toFixed(2),
        remaining: Decimal.max(remaining, 0).toFixed(2),
        status,
      },
    ];
  });

  const open = cycleContaining(todayIso, terms);
  return { bills, openCycle: { ...open, total: cycleTotal(open, charges).toFixed(2) } };
}
