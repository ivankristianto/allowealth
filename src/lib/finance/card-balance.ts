import Decimal from 'decimal.js';
import { addDaysISO } from '@/lib/utils/date';

export interface CardLedgerRow {
  id?: string;
  type: 'expense' | 'income' | 'transfer';
  amount: string;
  date: string;
  accountId: string;
  toAccountId: string | null;
  toAmount?: string | null;
}

export interface CardOpening {
  accountId: string;
  openingBalance: string;
  asOf: string | null;
  notInOpening?: ReadonlySet<string>;
}

export function cardOwedChange(row: CardLedgerRow, cardId: string): Decimal {
  const amount = new Decimal(row.amount);
  if (row.accountId === cardId && row.toAccountId === cardId) return new Decimal(0);
  if (row.accountId === cardId) return row.type === 'income' ? amount.negated() : amount;
  if (row.type === 'transfer' && row.toAccountId === cardId) {
    return new Decimal(row.toAmount || row.amount).negated();
  }
  return new Decimal(0);
}

export function cardBalanceOn(
  opening: CardOpening,
  rows: readonly CardLedgerRow[],
  day?: string
): string {
  let owed = new Decimal(opening.openingBalance || '0');
  for (const row of rows) {
    const change = cardOwedChange(row, opening.accountId);
    if (change.isZero()) continue;
    const answeredAfter = row.id !== undefined && opening.notInOpening?.has(row.id) === true;
    const afterOpening = opening.asOf === null || row.date > opening.asOf || answeredAfter;
    const byDay = day === undefined || row.date <= day;
    if (afterOpening && byDay) owed = owed.plus(change);
    else if (!afterOpening && !byDay) owed = owed.minus(change);
  }
  return owed.toFixed(2);
}

export function owedBeforeBills(
  opening: CardOpening,
  rows: readonly CardLedgerRow[],
  firstBilledDay: string
): string {
  const owed = cardBalanceOn(opening, rows, addDaysISO(firstBilledDay, -1));
  if (opening.asOf === null || opening.asOf < firstBilledDay) return owed;
  const recordedCredit = Decimal.min(opening.openingBalance || '0', 0);
  return Decimal.max(owed, recordedCredit).toFixed(2);
}
