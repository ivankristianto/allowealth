import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import { displayDecimals, showsAsZero } from '@/lib/formatting/currency-core';
import { formatExactCurrency } from '@/lib/formatting/currency';
import type { AccountClass, AccountType } from '@/lib/types/account';
import {
  getCurrentDateISO,
  getDatePartsInTimeZone,
  getMonthName,
  getStartOfMonthInTimeZone,
} from '@/lib/utils/date';
import { MINUS_SIGN } from '@/lib/utils/transaction-row';

export const CHART_MONTHS = 12;

export interface CalendarMonth {
  year: number;
  month: number;
}

export interface BalanceAccount {
  type: AccountType;
  account_class: AccountClass;
  currency: Currency;
  balance: string;
  initial_balance: string | null;
  status: 'active' | 'closed';
  last_updated: Date;
  created_at: Date;
}

export interface BalanceEntry {
  balance: string;
  recorded_at: Date;
  repeatsBalance: boolean;
}

export interface BalanceFlow {
  day: string;
  source: 'transactions' | 'cashflows';
  in: Decimal.Value;
  out: Decimal.Value;
}

export interface BalanceMonthsInput {
  account: BalanceAccount;
  timeZone: string;
  current: CalendarMonth;
  window: { first: CalendarMonth; last: CalendarMonth };
  entries: BalanceEntry[];
  entryBefore: BalanceEntry | null;
  flows: BalanceFlow[];
  cardStartOfLastMonth?: string;
}

export interface BalanceMonth extends CalendarMonth {
  isCurrent: boolean;
  isRecorded: boolean;
  isFirst: boolean;
  asOfDay: string;
  start: Decimal | null;
  moneyIn: Decimal;
  moneyOut: Decimal;
  contributions: Decimal;
  withdrawals: Decimal;
  afterBalance: Decimal;
  leftOutEarlier: Decimal;
  unexplained: Decimal;
  end: Decimal;
}

export interface BreakdownRow {
  key: string;
  label: string;
  value: string;
}

export interface MonthBreakdown {
  rows: BreakdownRow[];
  notes: string[];
}

const monthIndex = ({ year, month }: CalendarMonth) => year * 12 + month - 1;
const monthAt = (index: number): CalendarMonth => ({
  year: Math.floor(index / 12),
  month: (index % 12) + 1,
});
const monthOfDay = (day: string): CalendarMonth => {
  const [year, month] = day.split('-').map(Number);
  return { year: year!, month: month! };
};

export const monthKey = ({ year, month }: CalendarMonth) =>
  `${year}-${String(month).padStart(2, '0')}`;
export const startOfMonth = (month: CalendarMonth, timeZone: string) =>
  getStartOfMonthInTimeZone(monthKey(month), timeZone);
export const startOfNextMonth = (month: CalendarMonth, timeZone: string) =>
  startOfMonth(monthAt(monthIndex(month) + 1), timeZone);
export const monthLabel = ({ year, month }: CalendarMonth) => `${getMonthName(month)} ${year}`;

export function chartWindow(
  selected: CalendarMonth,
  current: CalendarMonth
): { first: CalendarMonth; last: CalendarMonth } {
  const isRecent =
    monthIndex(selected) > monthIndex(current) - CHART_MONTHS &&
    monthIndex(selected) <= monthIndex(current);
  const last = isRecent ? current : selected;
  return { first: monthAt(monthIndex(last) - CHART_MONTHS + 1), last };
}

const isCard = (account: BalanceAccount) => account.type === 'credit_card';
const isDebt = (account: BalanceAccount) => account.account_class === 'debt';

function firstMonthShown(input: BalanceMonthsInput) {
  const { account, timeZone, window, entries, entryBefore, flows } = input;
  if (entryBefore) return window.first;
  const months: CalendarMonth[] = entries.map((entry) =>
    getDatePartsInTimeZone(timeZone, entry.recorded_at)
  );
  if (isCard(account)) months.push(...flows.map((flow) => monthOfDay(flow.day)));
  if (months.length === 0) months.push(getDatePartsInTimeZone(timeZone, account.created_at));
  return monthAt(Math.max(monthIndex(window.first), Math.min(...months.map(monthIndex))));
}

const sumOf = (flows: BalanceFlow[], side: 'in' | 'out') =>
  flows.reduce((sum, flow) => sum.plus(flow[side]), new Decimal(0));

function openingBalance(account: BalanceAccount, firstEntry?: BalanceEntry): Decimal | null {
  if (account.initial_balance === null) return null;
  const initial = new Decimal(account.initial_balance);
  return !firstEntry || initial.equals(firstEntry.balance) ? initial : null;
}

export function buildBalanceMonths(input: BalanceMonthsInput): BalanceMonth[] {
  const { account, timeZone, current, window, entries, entryBefore, flows } = input;
  const netOf = (rows: BalanceFlow[]) => {
    const net = sumOf(rows, 'in').minus(sumOf(rows, 'out'));
    return isDebt(account) ? net.negated() : net;
  };
  const flowsIn = (month: CalendarMonth) =>
    flows.filter((flow) => monthIndex(monthOfDay(flow.day)) === monthIndex(month));

  const first = monthIndex(firstMonthShown(input));
  const last = monthIndex(window.last);
  const calendar = Array.from({ length: Math.max(0, last - first + 1) }, (_, offset) =>
    monthAt(first + offset)
  );

  let previousEnd = entryBefore ? new Decimal(entryBefore.balance) : null;
  if (isCard(account)) {
    const earlierChange = calendar
      .slice(0, -1)
      .reduce((sum, month) => sum.plus(netOf(flowsIn(month))), new Decimal(0));
    previousEnd = new Decimal(input.cardStartOfLastMonth ?? 0).minus(earlierChange);
  }
  let leftOut = new Decimal(0);
  let previousAsOf = entryBefore?.recorded_at ?? account.created_at;

  return calendar.map((month, offset) => {
    const isCurrent = monthIndex(month) === monthIndex(current);
    const isFirst = offset === 0 && !entryBefore;
    const monthFlows = flowsIn(month);
    const monthStart = startOfMonth(month, timeZone);
    const monthEnd = startOfNextMonth(month, timeZone);
    const monthEntries = entries.filter(
      ({ recorded_at }) => recorded_at >= monthStart && recorded_at < monthEnd
    );
    const latest = monthEntries.at(-1);
    const latestUpdate = monthEntries.findLast((entry) => !entry.repeatsBalance);

    const start =
      isFirst && !isCard(account) ? openingBalance(account, monthEntries[0]) : previousEnd;
    const pastAsOf = isCard(account)
      ? new Date(Number(monthEnd) - 1)
      : (latestUpdate?.recorded_at ?? previousAsOf);
    const asOf = isCurrent ? account.last_updated : pastAsOf;
    const isRecorded = isCard(account) || asOf >= monthStart;
    const asOfDay = getCurrentDateISO(timeZone, asOf);
    const net = netOf(
      isCard(account) ? monthFlows : monthFlows.filter((flow) => flow.day <= asOfDay)
    );
    const pastEnd = isCard(account)
      ? previousEnd!.plus(net)
      : (latest?.balance ?? start ?? account.balance);
    const end = new Decimal(isCurrent ? account.balance : pastEnd);

    const transactions = monthFlows.filter((flow) => flow.source === 'transactions');
    const cashflows = monthFlows.filter((flow) => flow.source === 'cashflows');
    const afterBalance = net.minus(netOf(monthFlows));
    const leftOutEarlier = leftOut;
    leftOut = (isRecorded ? new Decimal(0) : leftOut).minus(afterBalance);
    previousEnd = end;
    previousAsOf = asOf;
    return {
      ...month,
      isCurrent,
      isRecorded,
      isFirst,
      asOfDay,
      start,
      moneyIn: sumOf(transactions, 'in'),
      moneyOut: sumOf(transactions, 'out'),
      contributions: sumOf(cashflows, 'in'),
      withdrawals: sumOf(cashflows, 'out'),
      afterBalance,
      leftOutEarlier,
      unexplained: start ? end.minus(start).minus(net) : new Decimal(0),
      end,
    };
  });
}

const HOLDING_TYPES: readonly AccountType[] = ['time_deposit', 'other'];

export const showsNow = (account: BalanceAccount, month: BalanceMonth) =>
  month.isCurrent && account.status !== 'closed';

const addedEarlier = (account: BalanceAccount, month: BalanceMonth) =>
  account.account_class === 'non_liquid' && month.isRecorded && month.start
    ? month.leftOutEarlier
    : new Decimal(0);

function rowLabels(account: BalanceAccount, month: BalanceMonth, tracksMoneyMoved: boolean) {
  if (isDebt(account)) {
    return {
      start: 'Owed at the start',
      in: 'Payments',
      out: isCard(account) ? 'Purchases' : 'Borrowed',
      unexplained: isCard(account) ? 'Dated after this month' : 'Not explained',
      end: showsNow(account, month) ? 'Owed now' : 'Owed at the end',
    };
  }
  const start = month.isFirst ? 'First balance' : 'Started with';
  const end = showsNow(account, month) ? 'Now' : 'Ended with';
  if (account.account_class !== 'non_liquid') {
    return { start, in: 'Money in', out: 'Money out', unexplained: 'Not explained', end };
  }
  const isLoss = month.unexplained.minus(addedEarlier(account, month)).isNegative();
  const marketChange = isLoss ? 'Market loss' : 'Market gain';
  const otherChange =
    account.type === 'time_deposit' ? 'Interest and other changes' : 'Change in value';
  return {
    start,
    in: 'Money put in',
    out: 'Money taken out',
    unexplained:
      tracksMoneyMoved && !HOLDING_TYPES.includes(account.type) ? marketChange : otherChange,
    end,
  };
}

export function formatBalance(value: Decimal, currency: Currency): string {
  return formatExactCurrency(value.toString(), currency).replace('-', MINUS_SIGN);
}

function formatChange(value: Decimal, currency: Currency): string {
  const text = formatBalance(value, currency);
  return value.isPositive() && !showsAsZero(text) ? `+${text}` : text;
}

export const formatDay = (dayIso: string) =>
  new Date(`${dayIso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function unexplainedNote(account: BalanceAccount, month: BalanceMonth): string {
  if (isCard(account)) return 'Transactions with a later date already count in what is owed.';
  const isLower = month.unexplained.isNegative();
  const compared = `The recorded balance is ${isLower ? 'lower' : 'higher'} than the transactions add up to.`;
  if (!month.leftOutEarlier.isZero()) {
    const amount = formatChange(month.leftOutEarlier, account.currency);
    return `${compared} Transactions from earlier months (${amount}) were not in the starting balance, so they may be part of this.`;
  }
  if (account.type !== 'loan') return `${compared} One may be missing.`;
  return isLower
    ? `${compared} A payment may be missing.`
    : `${compared} Interest may have been added, or a transaction may be missing.`;
}

export function monthBreakdown(
  account: BalanceAccount,
  month: BalanceMonth,
  tracksMoneyMoved: boolean
): MonthBreakdown {
  const { currency } = account;
  const isInvestment = account.account_class === 'non_liquid';
  const labels = rowLabels(account, month, tracksMoneyMoved);
  const movedEarlier = addedEarlier(account, month);
  const unexplained = month.unexplained.minus(movedEarlier);
  const endRow = { key: 'end', label: labels.end, value: formatBalance(month.end, currency) };
  if (!month.start) {
    return {
      rows: [endRow],
      notes: ['This is the first month with a recorded balance, so there is nothing to compare.'],
    };
  }

  const inward = isDebt(account) ? month.moneyIn.negated() : month.moneyIn;
  const outward = isDebt(account) ? month.moneyOut : month.moneyOut.negated();
  const moneyIn = {
    key: 'in',
    label: labels.in,
    amount: inward,
    isShown: month.contributions.isZero(),
  };
  const moneyOut = {
    key: 'out',
    label: labels.out,
    amount: outward,
    isShown: !isInvestment || !outward.isZero(),
  };
  const changes = [
    ...(isDebt(account) ? [moneyOut, moneyIn] : [moneyIn, moneyOut]),
    { key: 'contributions', label: 'Contributions', amount: month.contributions, isShown: false },
    {
      key: 'withdrawals',
      label: 'Withdrawals',
      amount: month.withdrawals.negated(),
      isShown: false,
    },
    {
      key: 'after-balance',
      label: 'Not in this balance',
      amount: month.afterBalance,
      isShown: false,
    },
    { key: 'earlier', label: 'From earlier months', amount: movedEarlier, isShown: false },
    {
      key: 'unexplained',
      label: labels.unexplained,
      amount: unexplained,
      isShown: isInvestment && month.isRecorded,
    },
  ].filter(({ amount, isShown }) => isShown || !amount.isZero());

  const notes: string[] = [];
  if (!month.isRecorded) {
    notes.push(
      `No balance was recorded in ${monthLabel(month)}. This is the one from ${formatDay(month.asOfDay)}.`
    );
  }
  if (!month.afterBalance.isZero()) {
    notes.push(
      `Transactions dated after the balance of ${formatDay(month.asOfDay)} are not in this balance.`
    );
  }
  if (!movedEarlier.isZero()) {
    notes.push('Money moved in earlier months was not in the starting balance.');
  }
  if (!unexplained.isZero()) {
    if (!isInvestment) notes.push(unexplainedNote(account, month));
    else if (!tracksMoneyMoved) {
      notes.push(
        'No transfer in or out is recorded in these months, so this can include money you added.'
      );
    }
  }
  if (isCard(account) && month.end.isNegative() && !month.end.isZero()) {
    notes.push('Below zero means the card is in credit.');
  }
  const shown = (value: Decimal) => value.toDecimalPlaces(displayDecimals(currency));
  const shownSum = changes.reduce((sum, { amount }) => sum.plus(shown(amount)), shown(month.start));
  if (!shownSum.equals(shown(month.end))) {
    notes.push('Decimals are hidden, so these amounts can be off by a small rounding.');
  }

  return {
    rows: [
      { key: 'start', label: labels.start, value: formatBalance(month.start, currency) },
      ...changes.map(({ key, label, amount }) => ({
        key,
        label,
        value: formatChange(amount, currency),
      })),
      endRow,
    ],
    notes,
  };
}
