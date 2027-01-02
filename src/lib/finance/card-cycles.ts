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
  openCycle: CardCycle & { total: string; paid: string };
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

function visibleCycles(
  todayIso: string,
  terms: CardTerms,
  billsFrom = '',
  count = CARD_BILL_LOOKBACK_CYCLES
): CardCycle[] {
  const closed = closedCycles(todayIso, terms, count).filter(
    (cycle) => cycle.statementDate >= billsFrom
  );
  return [...closed, cycleContaining(todayIso, terms)];
}

export function firstBilledDay(todayIso: string, terms: CardTerms, billsFrom?: string): string {
  return visibleCycles(todayIso, terms, billsFrom)[0]!.startDate;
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
interface UnassignedPayment {
  date: string;
  amount: Decimal;
}

export function buildCardStatement(input: {
  terms: CardTerms;
  todayIso: string;
  charges: CardCharge[];
  payments: CardPayment[];
  owedBefore?: string;
  owedNow?: string;
  lookbackCycles?: number;
  billsFrom?: string;
}): CardStatement {
  const { terms, todayIso, charges, payments } = input;
  const cycles = visibleCycles(todayIso, terms, input.billsFrom, input.lookbackCycles);
  const first = cycles[0]!;
  const openIndex = cycles.length - 1;
  const totals = cycles.map((cycle) => cycleTotal(cycle, charges));
  const earlierIndex = cycles.length;
  const owedBefore = new Decimal(input.owedBefore ?? '0');
  const owed = [...totals, owedBefore].map((amount) => Decimal.max(amount, 0));
  const paid = owed.map(() => new Decimal(0));

  const unassigned: UnassignedPayment[] = [];
  if (owedBefore.lt(0)) unassigned.push({ date: first.startDate, amount: owedBefore.negated() });
  totals.slice(0, openIndex).forEach((total, index) => {
    if (total.lt(0)) {
      unassigned.push({ date: cycles[index]!.statementDate, amount: total.negated() });
    }
  });

  const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
  const sinceFirst = payments.filter((payment) => payment.date >= first.startDate).sort(byDate);
  for (const payment of sinceFirst) {
    const { statementDate } = payment;
    const named = cycles.findIndex((cycle) => cycle.statementDate === statementDate);
    const namesEarlier = statementDate !== null && statementDate < first.statementDate;
    const target = namesEarlier ? [earlierIndex] : named === -1 ? [] : [named];
    const amount = allocate(owed, paid, target, new Decimal(payment.amount));
    unassigned.push({ date: payment.date, amount });
  }

  const oldestFirst = cycles.map((_, index) => index);
  for (const payment of unassigned.sort(byDate)) {
    const isClosedByThen = (index: number) => cycles[index]!.statementDate < payment.date;
    const order = [
      ...oldestFirst.filter(isClosedByThen),
      earlierIndex,
      ...oldestFirst.filter((index) => !isClosedByThen(index)),
    ];
    allocate(owed, paid, order, payment.amount);
  }

  if (input.owedNow !== undefined) {
    const unpaid = oldestFirst.reduce(
      (sum, index) => sum.plus(owed[index]!).minus(paid[index]!),
      new Decimal(0)
    );
    allocate(owed, paid, oldestFirst, unpaid.minus(Decimal.max(input.owedNow, 0)));
  }

  const bills = cycles.slice(0, openIndex).flatMap((cycle, index): CardBill[] => {
    const total = totals[index]!;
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

  return {
    bills,
    openCycle: {
      ...cycles[openIndex]!,
      total: totals[openIndex]!.toFixed(2),
      paid: paid[openIndex]!.toFixed(2),
    },
  };
}
