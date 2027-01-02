import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type DbTransaction, getActiveSchema } from '@/db';
import { isExchange, receivedAmount } from '@/lib/finance/exchange';
import type { Effects } from '@/lib/events/fields';
import { getCurrentDateISO } from '@/lib/utils/date';
import { decimalAdd, decimalCompare, decimalSubtract } from '@/lib/utils/decimal';
import {
  entriesNotInOpening,
  forgetNotInOpening,
  saveNotInOpening,
  syncCardBalances,
} from './card-balance.service';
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
  'id' | 'name' | 'type' | 'status' | 'balance' | 'account_class' | 'card_balance_as_of'
>;

const ZERO = '0';
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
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
      card_balance_as_of: accounts.card_balance_as_of,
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
    .where(
      and(
        inArray(accountHistory.transaction_id, ids),
        sql`EXISTS (SELECT 1 FROM ${transactions} WHERE ${transactions.id} = ${accountHistory.transaction_id} AND ${transactions.type} = 'transfer')`
      )
    )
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

type RecordedDays = ReadonlyMap<string, string | null>;

function recordedDaysOf(
  tx: DbTransaction,
  accounts: readonly AccountRow[],
  timeZone: string
): RecordedDays {
  const { accountHistory } = getActiveSchema();
  const lastEntered = tx
    .select({ rowid: sql`MAX(${accountHistory}.rowid)` })
    .from(accountHistory)
    .where(
      and(
        inArray(
          accountHistory.account_id,
          accounts.filter((account) => account.type !== 'credit_card').map(({ id }) => id)
        ),
        isNull(accountHistory.transaction_id),
        isNull(accountHistory.balance_change)
      )
    )
    .groupBy(accountHistory.account_id);
  const entered = new Map(
    tx
      .select({ accountId: accountHistory.account_id, at: accountHistory.recorded_at })
      .from(accountHistory)
      .where(inArray(sql`${accountHistory}.rowid`, lastEntered))
      .all()
      .map((row) => [row.accountId, getCurrentDateISO(timeZone, row.at)])
  );
  return new Map(
    accounts.map((account) => [
      account.id,
      account.type === 'credit_card'
        ? account.card_balance_as_of
        : (entered.get(account.id) ?? null),
    ])
  );
}

export type TransferSide = 'from' | 'to';

export interface RecordedBalanceChoice {
  timeZone: string;
  includedIn?: readonly TransferSide[];
  sameDayDefault: 'included' | 'moves' | 'ask';
}

function sideIn(sides: readonly TransferSide[], accountId: string, terms: TransferTerms): boolean {
  const side = sideOf(accountId, terms);
  return side !== null && sides.includes(side);
}

function notEnteredThatDay(name: string): TransactionServiceError {
  return new TransactionServiceError(
    ServiceErrorCode.VALIDATION_ERROR,
    `The balance of "${name}" was not entered on the day of this entry, so it cannot already include it`,
    400
  );
}

function cardAlreadyCounts(
  tx: DbTransaction,
  account: AccountRow,
  entryId: string,
  day: string
): boolean {
  return (
    account.type === 'credit_card' &&
    account.card_balance_as_of !== null &&
    account.card_balance_as_of >= day &&
    !isNotInOpening(tx, account.id, entryId)
  );
}

function transferNames(
  accounts: readonly AccountRow[],
  transfer: TransferTerms,
  accountId: string
): string {
  const nameOf = (id: string | null) => accounts.find((account) => account.id === id)?.name ?? '';
  return accountId === transfer.account_id
    ? `Transfer to ${nameOf(transfer.to_account_id)}`
    : `Transfer from ${nameOf(transfer.account_id)}`;
}

function saveAfterOpening(
  tx: DbTransaction,
  account: AccountRow,
  entry: TransferTerms & { id: string },
  note: string,
  isRefund = false
): void {
  const change = isRefund ? decimalSubtract(ZERO, entry.amount) : changeOn(account, entry);
  const side = sideOf(account.id, entry) ?? 'from';
  saveNotInOpening(tx, { id: entry.id, cardId: account.id, side, note, change }, account.balance);
}

function unanswered(name: string): TransactionServiceError {
  return new TransactionServiceError(
    ServiceErrorCode.VALIDATION_ERROR,
    `The balance of "${name}" was entered on or after the day of this entry. Reload the page, then say whether it already includes this money`,
    400
  );
}

export function settleRecordedBalances(
  tx: DbTransaction,
  workspaceId: string,
  transfer: TransferTerms & { id: string; transaction_date: Date },
  choice: RecordedBalanceChoice
): Set<string> {
  const day = isoDay(transfer.transaction_date);
  const counting = new Set<string>();
  const accounts = loadAccounts(tx, workspaceId, accountIdsOf(transfer));
  const recordedDays = recordedDaysOf(tx, accounts, choice.timeZone);
  for (const account of accounts) {
    const recordedOn = recordedDays.get(account.id) ?? null;
    const named = choice.includedIn && sideIn(choice.includedIn, account.id, transfer);
    if (recordedOn === null || recordedOn < day) {
      if (named) throw notEnteredThatDay(account.name);
    } else if (recordedOn === day) {
      if (named === undefined && choice.sameDayDefault === 'ask') throw unanswered(account.name);
      if (named ?? choice.sameDayDefault === 'included') counting.add(account.id);
      else if (account.type === 'credit_card') {
        saveAfterOpening(tx, account, transfer, transferNames(accounts, transfer, account.id));
      }
    } else if (named || choice.sameDayDefault === 'included' || account.type === 'credit_card') {
      counting.add(account.id);
    }
  }
  return counting;
}

type CardTerms = TransferTerms & { id: string; transaction_date: Date };
type CardEntry = CardTerms & { type: 'expense' | 'income' | 'transfer' };

const isNotInOpening = (tx: DbTransaction, cardId: string, entryId: string) =>
  entriesNotInOpening(tx, [cardId]).get(cardId)?.has(entryId) ?? false;

const ENTRY_NOTES = { expense: 'Purchase', income: 'Refund' } as const;

export function settleCardBalances(
  tx: DbTransaction,
  workspaceId: string,
  entry: CardEntry,
  includedIn: readonly TransferSide[]
): void {
  const day = isoDay(entry.transaction_date);
  const accounts = loadAccounts(tx, workspaceId, accountIdsOf(entry));
  for (const account of accounts) {
    if (account.type !== 'credit_card') continue;
    const recordedOn = account.card_balance_as_of;
    if (sideIn(includedIn, account.id, entry)) {
      if (recordedOn === null || recordedOn < day) throw notEnteredThatDay(account.name);
      forgetNotInOpening(tx, account.id, entry.id);
    } else if (recordedOn === day) {
      const note =
        entry.type === 'transfer'
          ? transferNames(accounts, entry, account.id)
          : ENTRY_NOTES[entry.type];
      saveAfterOpening(tx, account, entry, note, entry.type === 'income');
    }
  }
}

export function assertAnswered(
  tx: DbTransaction,
  workspaceId: string,
  entry: CardTerms,
  cardsIncludingBefore: readonly string[] = []
): void {
  const day = isoDay(entry.transaction_date);
  const asked = loadAccounts(tx, workspaceId, accountIdsOf(entry)).find(
    (account) =>
      cardAlreadyCounts(tx, account, entry.id, day) && !cardsIncludingBefore.includes(account.id)
  );
  if (asked) throw unanswered(asked.name);
}

export function cardsIncluding(
  tx: DbTransaction,
  workspaceId: string,
  entry: TransferTerms & { id: string; transaction_date: Date }
): TransferSide[] {
  const day = isoDay(entry.transaction_date);
  return loadAccounts(tx, workspaceId, accountIdsOf(entry)).flatMap((account) => {
    const side = sideOf(account.id, entry);
    return side && cardAlreadyCounts(tx, account, entry.id, day) ? [side] : [];
  });
}

export function recordedBalanceDays(
  tx: DbTransaction,
  workspaceId: string,
  accountIds: string[],
  timeZone: string
): RecordedDays {
  return recordedDaysOf(tx, loadAccounts(tx, workspaceId, accountIds), timeZone);
}

export function matchesSavedChoice(
  tx: DbTransaction,
  workspaceId: string,
  saved: TransferTerms & { id: string; transaction_date: Date },
  timeZone: string,
  includedIn: readonly TransferSide[]
): boolean {
  const linked = linkedChanges(tx, saved.id);
  const day = isoDay(saved.transaction_date);
  const accounts = loadAccounts(tx, workspaceId, accountIdsOf(saved));
  const recordedDays = recordedDaysOf(tx, accounts, timeZone);
  return accounts.every((account) => {
    const recordedOn = recordedDays.get(account.id) ?? null;
    const counted =
      account.type === 'credit_card'
        ? cardAlreadyCounts(tx, account, saved.id, day)
        : (linked.get(account.id)?.alreadyCounted ?? false);
    if (sideIn(includedIn, account.id, saved)) return counted;
    return !counted || recordedOn !== day;
  });
}

export function applyTransferInTx(
  tx: DbTransaction,
  workspaceId: string,
  transfer: TransferRow,
  now: Date,
  alreadyCounted: ReadonlySet<string> = new Set()
): Map<string, string> {
  const touched = loadAccounts(tx, workspaceId, accountIdsOf(transfer));
  const cardBalances = syncCardBalances(tx, workspaceId, now);
  const balances = new Map<string, string>();
  const saved = linkedChanges(tx, transfer.id);
  for (const account of touched) {
    const counted = alreadyCounted.has(account.id);
    const change = changeOn(account, transfer);
    const balance =
      cardBalances.get(account.id) ?? decimalAdd(account.balance, counted ? ZERO : change);
    const note = transferNames(touched, transfer, account.id);
    balances.set(account.id, balance);
    if (!counted) saveBalance(tx, account.id, balance, now);
    if (saved.has(account.id)) continue;
    addHistory(tx, {
      account_id: account.id,
      balance,
      notes: counted ? `${note} (already in this balance)` : note,
      recorded_at: now,
      transaction_id: transfer.id,
      balance_change: counted ? null : change,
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
    {
      firstRowId: string;
      firstChange: string;
      total: string;
      side: TransferSide | null;
      alreadyCounted: boolean;
    }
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
        alreadyCounted: row.change === null,
      });
    }
  }
  return byAccount;
}

export interface BalanceUpdate {
  account_id: string;
  moved: boolean;
  message: string;
}

export function cardBalanceUpdate(
  tx: DbTransaction,
  workspaceId: string,
  entry: { id: string; account_id: string; transaction_date: Date }
): { from: BalanceUpdate } | null {
  const [account] = loadAccounts(tx, workspaceId, [entry.account_id]);
  if (account?.type !== 'credit_card') return null;
  const moved = !cardAlreadyCounts(tx, account, entry.id, isoDay(entry.transaction_date));
  const message = moved
    ? 'This entry changed what is owed on the card.'
    : 'Not changed: the card balance entered for that day or later already includes this entry.';
  return { from: { account_id: account.id, moved, message } };
}

export interface TransferBalanceUpdates {
  from: BalanceUpdate;
  to: BalanceUpdate;
}

export function transferBalanceUpdates(
  tx: DbTransaction,
  transfer: { id: string; account_id: string; to_account_id: string }
): TransferBalanceUpdates {
  const linked = linkedChanges(tx, transfer.id);
  const updateOf = (accountId: string): BalanceUpdate => {
    const own = linked.get(accountId);
    const moved = own !== undefined && decimalCompare(own.total, ZERO) !== 0;
    let message = 'This transfer did not change the balance.';
    if (moved) message = 'This transfer changed the balance.';
    else if (own?.alreadyCounted) {
      message =
        'Not changed: a balance recorded on or after the transfer date already includes this transfer.';
    }
    return { account_id: accountId, moved, message };
  };
  return { from: updateOf(transfer.account_id), to: updateOf(transfer.to_account_id) };
}

export function transferBalanceEffects(
  tx: DbTransaction,
  workspaceId: string,
  transferId: string,
  change: 'saved' | 'deleted' = 'saved'
): Effects {
  const { transactions } = getActiveSchema();
  const transfer = tx.select().from(transactions).where(eq(transactions.id, transferId)).get();
  if (!transfer) return {};
  const transferDay = isoDay(transfer.transaction_date);
  const accounts = loadAccounts(tx, workspaceId, accountIdsOf(transfer));
  const linked = linkedChanges(tx, transferId);
  const effectOn = (accountId: string | null) => {
    const account = accounts.find((row) => row.id === accountId);
    if (account?.type === 'credit_card') {
      const alreadyCounted = cardAlreadyCounts(tx, account, transfer.id, transferDay);
      return { moved: !alreadyCounted, alreadyCounted };
    }
    const own = accountId === null ? undefined : linked.get(accountId);
    if (!own) return { moved: false, alreadyCounted: false };
    const counts = decimalCompare(own.total, ZERO) !== 0;
    const moved = counts || (change === 'deleted' && !own.alreadyCounted);
    return { moved, alreadyCounted: own.alreadyCounted };
  };
  const from = effectOn(transfer.account_id);
  const to = effectOn(transfer.to_account_id);
  return {
    source_balance_moved: from.moved,
    destination_balance_moved: to.moved,
    source_already_counted: from.alreadyCounted,
    destination_already_counted: to.alreadyCounted,
  };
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
    const cardStays = decimalCompare(cardBalances.get(account.id) ?? '0', account.balance) === 0;
    if (own?.alreadyCounted && (account.type !== 'credit_card' || cardStays)) continue;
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
