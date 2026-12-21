import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type { OpenPayment, ReceivedPayment } from '@/lib/contracts/schedule';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import type { UpcomingCardBill } from '@/lib/recurring/card-bills';

interface CurrencyAmount {
  currency: Currency;
  amount: string;
}

interface CurrencyCashflow {
  currency: Currency;
  income: string;
  expenses: string;
  net: string;
}

export interface RecurringMonthlySummary {
  upcomingIncomeCount: number;
  upcomingExpenseCount: number;
  incomeByCurrency: CurrencyAmount[];
  expenseByCurrency: CurrencyAmount[];
  netByCurrency: CurrencyCashflow[];
  /** The part of `incomeByCurrency` that holdings' schedules expect. */
  scheduledIncomeByCurrency: CurrencyAmount[];
  scheduledIncomeCount: number;
}

type Totals = Map<Currency, Decimal>;

function add(totals: Totals, currency: Currency, amount: string): void {
  totals.set(currency, (totals.get(currency) ?? new Decimal(0)).plus(amount || '0'));
}

function mapAmounts(totals: Totals): CurrencyAmount[] {
  return Array.from(totals.entries())
    .map(([currency, amount]) => ({ currency, amount: amount.toString() }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function buildRecurringMonthlySummary(
  occurrences: RecurringOccurrenceOutput[],
  scheduledPayments: OpenPayment[] = [],
  cardBills: UpcomingCardBill[] = []
): RecurringMonthlySummary {
  const income: Totals = new Map();
  const expenses: Totals = new Map();
  const scheduled: Totals = new Map();

  let upcomingIncomeCount = 0;
  let upcomingExpenseCount = 0;

  for (const occurrence of occurrences) {
    if (occurrence.templateType === 'income') {
      upcomingIncomeCount += 1;
      add(income, occurrence.currency, occurrence.templateAmount);
    } else if (occurrence.templateType === 'expense') {
      upcomingExpenseCount += 1;
      add(expenses, occurrence.currency, occurrence.templateAmount);
    }
  }
  for (const bill of cardBills) {
    upcomingExpenseCount += 1;
    add(expenses, bill.currency, bill.remaining);
  }
  for (const payment of scheduledPayments) {
    upcomingIncomeCount += 1;
    add(income, payment.currency, payment.amount);
    add(scheduled, payment.currency, payment.amount);
  }

  const currencies = new Set([...income.keys(), ...expenses.keys()]);
  const netByCurrency = Array.from(currencies)
    .map((currency) => {
      const incoming = income.get(currency) ?? new Decimal(0);
      const outgoing = expenses.get(currency) ?? new Decimal(0);
      return {
        currency,
        income: incoming.toString(),
        expenses: outgoing.toString(),
        net: incoming.minus(outgoing).toString(),
      };
    })
    .sort((a, b) => a.currency.localeCompare(b.currency));

  return {
    upcomingIncomeCount,
    upcomingExpenseCount,
    incomeByCurrency: mapAmounts(income),
    expenseByCurrency: mapAmounts(expenses),
    netByCurrency,
    scheduledIncomeByCurrency: mapAmounts(scheduled),
    scheduledIncomeCount: scheduledPayments.length,
  };
}

export interface CurrencySplit {
  currency: Currency;
  total: string;
  settled: string;
  pending: string;
}

export interface RecurringMonthTotals {
  income: CurrencySplit[];
  expenses: CurrencySplit[];
  net: CurrencySplit[];
  scheduledIncomeCount: number;
}

export interface RecurringMonthItems {
  occurrences: RecurringOccurrenceOutput[];
  openPayments?: OpenPayment[];
  receivedPayments?: ReceivedPayment[];
}

interface SplitTotals {
  settled: Totals;
  pending: Totals;
}

function splitAmounts({ settled, pending }: SplitTotals): CurrencySplit[] {
  const currencies = new Set([...settled.keys(), ...pending.keys()]);
  return Array.from(currencies)
    .map((currency) => {
      const done = settled.get(currency) ?? new Decimal(0);
      const open = pending.get(currency) ?? new Decimal(0);
      return {
        currency,
        total: done.plus(open).toString(),
        settled: done.toString(),
        pending: open.toString(),
      };
    })
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

function netSplit(income: SplitTotals, expenses: SplitTotals): CurrencySplit[] {
  const minus = (a: Totals, b: Totals): Totals => {
    const result: Totals = new Map();
    for (const currency of new Set([...a.keys(), ...b.keys()])) {
      result.set(
        currency,
        (a.get(currency) ?? new Decimal(0)).minus(b.get(currency) ?? new Decimal(0))
      );
    }
    return result;
  };
  return splitAmounts({
    settled: minus(income.settled, expenses.settled),
    pending: minus(income.pending, expenses.pending),
  });
}

export function buildRecurringMonthTotals({
  occurrences,
  openPayments = [],
  receivedPayments = [],
}: RecurringMonthItems): RecurringMonthTotals {
  const income: SplitTotals = { settled: new Map(), pending: new Map() };
  const expenses: SplitTotals = { settled: new Map(), pending: new Map() };

  for (const occurrence of occurrences) {
    const side = occurrence.templateType === 'income' ? income : expenses;
    if (occurrence.status === 'confirmed') {
      add(
        side.settled,
        occurrence.currency,
        occurrence.confirmed_amount ?? occurrence.templateAmount
      );
    } else if (occurrence.status === 'pending') {
      add(side.pending, occurrence.currency, occurrence.templateAmount);
    }
  }
  for (const payment of openPayments) add(income.pending, payment.currency, payment.amount);
  for (const payment of receivedPayments) add(income.settled, payment.currency, payment.amount);

  return {
    income: splitAmounts(income),
    expenses: splitAmounts(expenses),
    net: netSplit(income, expenses),
    scheduledIncomeCount: openPayments.length + receivedPayments.length,
  };
}
