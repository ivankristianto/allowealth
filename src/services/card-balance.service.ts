import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { type DbTransaction, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { cardBalanceOn, type CardLedgerRow, type CardOpening } from '@/lib/finance/card-balance';
import { decimalCompare } from '@/lib/utils/decimal';

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function loadCards(tx: DbTransaction, workspaceId: string, cardIds?: readonly string[]) {
  const { accounts } = getActiveSchema();
  return tx
    .select({
      accountId: accounts.id,
      balance: accounts.balance,
      openingBalance: accounts.initial_balance,
      asOf: accounts.card_balance_as_of,
    })
    .from(accounts)
    .where(
      and(
        eq(accounts.workspace_id, workspaceId),
        eq(accounts.type, 'credit_card'),
        isNull(accounts.deleted_at),
        cardIds ? inArray(accounts.id, [...cardIds]) : undefined
      )
    )
    .all();
}

function loadLedger(
  tx: DbTransaction,
  workspaceId: string,
  cardIds: readonly string[]
): CardLedgerRow[] {
  const { transactions } = getActiveSchema();
  return tx
    .select({
      type: transactions.type,
      amount: transactions.amount,
      date: transactions.transaction_date,
      accountId: transactions.account_id,
      toAccountId: transactions.to_account_id,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspace_id, workspaceId),
        isNull(transactions.deleted_at),
        or(
          inArray(transactions.account_id, [...cardIds]),
          inArray(transactions.to_account_id, [...cardIds])
        )
      )
    )
    .all()
    .map((row) => ({ ...row, date: isoDay(row.date) }));
}

function openingOf(card: {
  accountId: string;
  openingBalance: string | null;
  asOf: string | null;
}): CardOpening {
  return {
    accountId: card.accountId,
    openingBalance: card.openingBalance ?? '0',
    asOf: card.asOf,
  };
}

export function cardBalancesOnDay(
  tx: DbTransaction,
  workspaceId: string,
  cardIds: readonly string[],
  day?: string
): Map<string, string> {
  const balances = new Map<string, string>();
  if (cardIds.length === 0) return balances;
  const cards = loadCards(tx, workspaceId, cardIds);
  if (cards.length === 0) return balances;
  const ledger = loadLedger(
    tx,
    workspaceId,
    cards.map((card) => card.accountId)
  );
  for (const card of cards) {
    balances.set(card.accountId, cardBalanceOn(openingOf(card), ledger, day));
  }
  return balances;
}

export function syncCardBalances(
  tx: DbTransaction,
  workspaceId: string,
  now: Date = new Date()
): Map<string, string> {
  const { accounts } = getActiveSchema();
  const cards = loadCards(tx, workspaceId);
  const balances = new Map<string, string>();
  if (cards.length === 0) return balances;
  const ledger = loadLedger(
    tx,
    workspaceId,
    cards.map((card) => card.accountId)
  );
  for (const card of cards) {
    const owed = cardBalanceOn(openingOf(card), ledger);
    balances.set(card.accountId, owed);
    if (decimalCompare(owed, card.balance) === 0) continue;
    tx.update(accounts)
      .set({ balance: owed, last_updated: now, updated_at: now })
      .where(eq(accounts.id, card.accountId))
      .run();
  }
  return balances;
}

export function syncWorkspaceCardBalances(db: IDatabase, workspaceId: string): void {
  runTransaction(db, (tx) => {
    syncCardBalances(tx, workspaceId);
  });
}
