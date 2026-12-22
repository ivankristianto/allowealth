import Decimal from 'decimal.js';

export interface CardLedgerRow {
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
    const afterOpening = opening.asOf === null || row.date > opening.asOf;
    const byDay = day === undefined || row.date <= day;
    if (afterOpening && byDay) owed = owed.plus(change);
    else if (!afterOpening && !byDay) owed = owed.minus(change);
  }
  return owed.toFixed(2);
}
