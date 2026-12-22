import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type DbTransaction, getActiveSchema } from '@/db';
import { isExchange, receivedAmount } from '@/lib/finance/exchange';
import { decimalAdd, decimalCompare, decimalSubtract } from '@/lib/utils/decimal';
import { syncCardBalances } from './card-balance.service';
import { ServiceErrorCode, TransactionServiceError } from './service-errors';

export interface TransferRow {
  id: string;
  account_id: string;
  to_account_id: string | null;
  amount: string;
  to_amount: string | null;
  created_at: Date;
}

type TransferTerms = Omit<TransferRow, 'id' | 'created_at'>;
type AccountRow = Pick<
  typeof import('@/db').accounts.$inferSelect,
  'id' | 'name' | 'type' | 'status' | 'balance' | 'account_class'
>;

const ZERO = '0';
const historyOrder = () => {
  const { accountHistory } = getActiveSchema();
  return [accountHistory.recorded_at, sql`${accountHistory}.rowid`] as const;
};

function loadAccounts(tx: DbTransaction, workspaceId: string, ids: string[]): AccountRow[] {
  const { accounts } = getActiveSchema();
  return tx
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      status: accounts.status,
      balance: accounts.balance,
      account_class: accounts.account_class,
    })
    .from(accounts)
    .where(
      and(
        inArray(accounts.id, ids),
        eq(accounts.workspace_id, workspaceId),
        isNull(accounts.deleted_at)
      )
    )
    .all();
}

const isOwed = (account: AccountRow) => account.account_class === 'debt';

function changeOn(
  account: AccountRow,
  terms: TransferTerms,
  owed: boolean = isOwed(account)
): string {
  let change = ZERO;
  if (terms.account_id === account.id) {
    change = owed ? decimalAdd(change, terms.amount) : decimalSubtract(change, terms.amount);
  }
  if (terms.to_account_id === account.id) {
    const received = receivedAmount(terms);
    change = owed ? decimalSubtract(change, received) : decimalAdd(change, received);
  }
  return change;
}

type TransferSide = 'from' | 'to';

function sideOf(accountId: string, terms: TransferTerms | null): TransferSide | null {
  if (terms?.account_id === accountId) return 'from';
  return terms?.to_account_id === accountId ? 'to' : null;
}

function wasOwedWhenEntered(
  account: AccountRow,
  moved: { total: string; side: TransferSide | null }
): boolean {
  const direction = decimalCompare(moved.total, ZERO);
  if (direction === 0 || moved.side === null) return isOwed(account);
  return (moved.side === 'from') === direction > 0;
}

function accountIdsOf(terms: TransferTerms): string[] {
  return [terms.account_id, terms.to_account_id].filter((id): id is string => id !== null);
}

function saveBalance(tx: DbTransaction, accountId: string, balance: string, now: Date): void {
  const { accounts } = getActiveSchema();
  tx.update(accounts)
    .set({ balance, last_updated: now, updated_at: now })
    .where(eq(accounts.id, accountId))
    .run();
}

function addHistory(
  tx: DbTransaction,
  row: Omit<typeof import('@/db').accountHistory.$inferInsert, 'id'>
): void {
  const { accountHistory } = getActiveSchema();
  tx.insert(accountHistory)
    .values({ id: nanoid(), ...row })
    .run();
}

export function transferNote(row: { to_amount: string | null }, action: 'edited' | 'deleted') {
  return `${isExchange(row) ? 'Exchange' : 'Transfer'} ${action}`;
}

export function balanceMovingTransferIds(tx: DbTransaction, ids: string[]): Set<string> {
  const { accountHistory, transactions } = getActiveSchema();
  if (ids.length === 0) return new Set();
  const linked = tx
    .selectDistinct({ id: accountHistory.transaction_id })
    .from(accountHistory)
    .where(inArray(accountHistory.transaction_id, ids))
    .all();
  const exchanges = tx
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        inArray(transactions.id, ids),
        eq(transactions.type, 'transfer'),
        isNotNull(transactions.to_amount)
      )
    )
    .all();
  return new Set([...linked, ...exchanges].flatMap((row) => (row.id ? [row.id] : [])));
}

export function applyTransferInTx(
  tx: DbTransaction,
  workspaceId: string,
  transfer: TransferRow,
  noteFor: (accountId: string) => string,
  now: Date
): Map<string, string> {
  const touched = loadAccounts(tx, workspaceId, accountIdsOf(transfer));
  const cardBalances = syncCardBalances(tx, workspaceId, now);
  const balances = new Map<string, string>();
  for (const account of touched) {
    const change = changeOn(account, transfer);
    const balance = cardBalances.get(account.id) ?? decimalAdd(account.balance, change);
    balances.set(account.id, balance);
    saveBalance(tx, account.id, balance, now);
    addHistory(tx, {
      account_id: account.id,
      balance,
      notes: noteFor(account.id),
      recorded_at: now,
      transaction_id: transfer.id,
      balance_change: change,
      transfer_side: sideOf(account.id, transfer),
    });
  }
  return balances;
}

function linkedChanges(tx: DbTransaction, transferId: string) {
  const { accountHistory } = getActiveSchema();
  const rows = tx
    .select({
      id: accountHistory.id,
      accountId: accountHistory.account_id,
      change: accountHistory.balance_change,
      side: accountHistory.transfer_side,
    })
    .from(accountHistory)
    .where(eq(accountHistory.transaction_id, transferId))
    .orderBy(...historyOrder().map((column) => asc(column)))
    .all();
  const byAccount = new Map<
    string,
    { firstRowId: string; firstChange: string; total: string; side: TransferSide | null }
  >();
  for (const row of rows) {
    const change = row.change ?? ZERO;
    const known = byAccount.get(row.accountId);
    if (known) known.total = decimalAdd(known.total, change);
    else {
      byAccount.set(row.accountId, {
        firstRowId: row.id,
        firstChange: change,
        total: change,
        side: row.side,
      });
    }
  }
  return byAccount;
}

function shiftHistoryUntilManualBalance(
  tx: DbTransaction,
  accountId: string,
  fromRowId: string,
  delta: string
): void {
  const { accountHistory } = getActiveSchema();
  const rows = tx
    .select({
      id: accountHistory.id,
      balance: accountHistory.balance,
      transactionId: accountHistory.transaction_id,
    })
    .from(accountHistory)
    .where(eq(accountHistory.account_id, accountId))
    .orderBy(...historyOrder().map((column) => asc(column)))
    .all();
  for (const row of rows.slice(rows.findIndex((entry) => entry.id === fromRowId))) {
    if (row.transactionId === null) break;
    tx.update(accountHistory)
      .set({ balance: decimalAdd(row.balance, delta) })
      .where(eq(accountHistory.id, row.id))
      .run();
  }
}

function insertPastMovement(
  tx: DbTransaction,
  accountId: string,
  transfer: TransferRow,
  delta: string,
  side: TransferSide | null,
  note: string
): boolean {
  const { accountHistory } = getActiveSchema();
  const before = tx
    .select({ balance: accountHistory.balance })
    .from(accountHistory)
    .where(
      and(
        eq(accountHistory.account_id, accountId),
        lte(accountHistory.recorded_at, transfer.created_at)
      )
    )
    .orderBy(...historyOrder().map((column) => desc(column)))
    .limit(1)
    .get();
  if (!before) return false;
  const id = nanoid();
  tx.insert(accountHistory)
    .values({
      id,
      account_id: accountId,
      balance: before.balance,
      notes: note,
      recorded_at: transfer.created_at,
      transaction_id: transfer.id,
      balance_change: delta,
      transfer_side: side,
    })
    .run();
  shiftHistoryUntilManualBalance(tx, accountId, id, delta);
  return true;
}

function closedAccountMessage(
  accounts: ReadonlyArray<{ name: string; status: string } | null>
): string | null {
  const closed = accounts.find((account) => account?.status === 'closed');
  return closed
    ? `"${closed.name}" is deactivated. Reopen it from Closed accounts, then change this transfer`
    : null;
}

type LinkedChanges = ReturnType<typeof linkedChanges>;

function movedAccountIds(linked: LinkedChanges, before: TransferTerms): string[] {
  if (linked.size === 0) return accountIdsOf(before);
  return [...linked].flatMap(([id, own]) => (decimalCompare(own.total, ZERO) === 0 ? [] : [id]));
}

export function deletionRefusal(
  tx: DbTransaction,
  workspaceId: string,
  transfer: TransferRow
): string | null {
  const ids = movedAccountIds(linkedChanges(tx, transfer.id), transfer);
  return closedAccountMessage(loadAccounts(tx, workspaceId, ids));
}

export function reviseTransferInTx(
  tx: DbTransaction,
  workspaceId: string,
  before: TransferRow,
  after: TransferTerms | null,
  note: string,
  now: Date
): void {
  const { accountHistory } = getActiveSchema();
  const linked = linkedChanges(tx, before.id);
  if (linked.size === 0 && !isExchange(before)) {
    syncCardBalances(tx, workspaceId, now);
    return;
  }

  const ids = new Set([...movedAccountIds(linked, before), ...(after ? accountIdsOf(after) : [])]);
  const touched = loadAccounts(tx, workspaceId, [...ids]);
  const refusal = closedAccountMessage(touched);
  if (refusal) throw new TransactionServiceError(ServiceErrorCode.ACCOUNT_CLOSED, refusal, 400);
  const cardBalances = syncCardBalances(tx, workspaceId, now);

  for (const account of touched) {
    const own = linked.get(account.id);
    const alreadyLinked = linked.size > 0;
    const moved = alreadyLinked ? (own?.total ?? ZERO) : changeOn(account, before);
    const owed = own ? wasOwedWhenEntered(account, own) : isOwed(account);
    const wanted = after ? changeOn(account, after, owed) : ZERO;
    const delta = decimalSubtract(wanted, moved);
    const balance = cardBalances.get(account.id) ?? decimalAdd(account.balance, delta);
    const changed = decimalCompare(delta, ZERO) !== 0;
    const side = sideOf(account.id, after);
    const sideChanged = own !== undefined && own.side !== side;
    if (
      alreadyLinked &&
      !changed &&
      !sideChanged &&
      decimalCompare(balance, account.balance) === 0
    ) {
      continue;
    }

    let carried = false;
    if (own) {
      tx.update(accountHistory)
        .set({ balance_change: decimalAdd(own.firstChange, delta), transfer_side: side })
        .where(eq(accountHistory.id, own.firstRowId))
        .run();
      if (account.type !== 'credit_card') {
        shiftHistoryUntilManualBalance(tx, account.id, own.firstRowId, delta);
      }
      carried = true;
    } else if (alreadyLinked && account.type !== 'credit_card') {
      carried = insertPastMovement(tx, account.id, before, delta, side, note);
    }
    saveBalance(tx, account.id, balance, now);
    addHistory(tx, {
      account_id: account.id,
      balance,
      notes: note,
      recorded_at: now,
      transaction_id: before.id,
      balance_change: carried ? ZERO : wanted,
      transfer_side: side,
    });
  }
}
