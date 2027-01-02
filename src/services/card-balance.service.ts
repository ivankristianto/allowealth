import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type DbTransaction, getActiveSchema } from '@/db';
import { cardBalanceOn, type CardLedgerRow, type CardOpening } from '@/lib/finance/card-balance';
import { lastDayOfMonth, monthOfDate } from '@/lib/finance/months';
import { decimalAdd, decimalCompare } from '@/lib/utils/decimal';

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
      id: transactions.id,
      type: transactions.type,
      amount: transactions.amount,
      date: transactions.transaction_date,
      accountId: transactions.account_id,
      toAccountId: transactions.to_account_id,
      toAmount: transactions.to_amount,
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

function openingOf(
  card: { accountId: string; openingBalance: string | null; asOf: string | null },
  answers: ReadonlyMap<string, ReadonlySet<string>>
): CardOpening {
  return {
    accountId: card.accountId,
    openingBalance: card.openingBalance ?? '0',
    asOf: card.asOf,
    notInOpening: answers.get(card.accountId),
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
  const answers = entriesNotInOpening(
    tx,
    cards.map((card) => card.accountId)
  );
  for (const card of cards) {
    balances.set(card.accountId, cardBalanceOn(openingOf(card, answers), ledger, day));
  }
  return balances;
}

export function cardMonthEnds(
  tx: DbTransaction,
  workspaceId: string,
  cardIds: readonly string[],
  months: readonly string[]
): Map<string, { balances: string[]; activeMonths: string[] }> {
  if (cardIds.length === 0) return new Map();
  const cards = loadCards(tx, workspaceId, cardIds);
  const ledgers = new Map<string, CardLedgerRow[]>(cards.map((card) => [card.accountId, []]));
  for (const row of loadLedger(tx, workspaceId, [...ledgers.keys()])) {
    for (const id of new Set([row.accountId, row.toAccountId])) {
      if (id) ledgers.get(id)?.push(row);
    }
  }
  const answers = entriesNotInOpening(tx, [...ledgers.keys()]);
  return new Map(
    cards.map((card) => {
      const opening = openingOf(card, answers);
      const ledger = ledgers.get(card.accountId)!;
      return [
        card.accountId,
        {
          balances: months.map((month) => cardBalanceOn(opening, ledger, lastDayOfMonth(month))),
          activeMonths: months.filter((month) =>
            ledger.some((row) => monthOfDate(row.date) === month)
          ),
        },
      ];
    })
  );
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
  const answers = entriesNotInOpening(
    tx,
    cards.map((card) => card.accountId)
  );
  for (const card of cards) {
    const owed = cardBalanceOn(openingOf(card, answers), ledger);
    balances.set(card.accountId, owed);
    if (decimalCompare(owed, card.balance) === 0) continue;
    tx.update(accounts)
      .set({ balance: owed, last_updated: now, updated_at: now })
      .where(eq(accounts.id, card.accountId))
      .run();
  }
  return balances;
}

export function isBalanceEntry(): SQL {
  const { accountHistory, transactions } = getActiveSchema();
  return sql`(${accountHistory.transaction_id} IS NULL OR NOT EXISTS (SELECT 1 FROM ${transactions} AS entry WHERE entry.id = ${accountHistory.transaction_id} AND entry.type != 'transfer'))`;
}

export function entriesNotInOpening(
  tx: DbTransaction,
  cardIds: readonly string[]
): Map<string, Set<string>> {
  const { accountHistory } = getActiveSchema();
  const answers = tx
    .select({ cardId: accountHistory.account_id, entryId: accountHistory.transaction_id })
    .from(accountHistory)
    .where(
      and(
        inArray(accountHistory.account_id, [...cardIds]),
        eq(accountHistory.not_in_entered_balance, true)
      )
    )
    .all();
  const byCard = new Map<string, Set<string>>(cardIds.map((id) => [id, new Set()]));
  for (const { cardId, entryId } of answers) if (entryId) byCard.get(cardId)?.add(entryId);
  return byCard;
}

export function saveNotInOpening(
  tx: DbTransaction,
  entry: { id: string; cardId: string; side: 'from' | 'to'; note: string; change: string },
  owedBefore: string
): void {
  const { accountHistory } = getActiveSchema();
  const existing = tx
    .select({ id: accountHistory.id })
    .from(accountHistory)
    .where(
      and(eq(accountHistory.transaction_id, entry.id), eq(accountHistory.account_id, entry.cardId))
    )
    .orderBy(sql`${accountHistory}.rowid`)
    .limit(1)
    .get();
  if (existing) {
    tx.update(accountHistory)
      .set({ not_in_entered_balance: true })
      .where(eq(accountHistory.id, existing.id))
      .run();
    return;
  }
  tx.insert(accountHistory)
    .values({
      id: nanoid(),
      account_id: entry.cardId,
      balance: decimalAdd(owedBefore, entry.change),
      notes: entry.note,
      recorded_at: new Date(),
      transaction_id: entry.id,
      balance_change: entry.change,
      transfer_side: entry.side,
      not_in_entered_balance: true,
    })
    .run();
}

export function forgetNotInOpening(tx: DbTransaction, cardId: string, entryId?: string): void {
  const { accountHistory } = getActiveSchema();
  tx.update(accountHistory)
    .set({ not_in_entered_balance: null })
    .where(
      and(
        eq(accountHistory.account_id, cardId),
        entryId ? eq(accountHistory.transaction_id, entryId) : undefined,
        eq(accountHistory.not_in_entered_balance, true)
      )
    )
    .run();
}
