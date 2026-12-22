import { and, eq, inArray, isNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type DbTransaction, getActiveSchema } from '@/db';
import { decimalAdd, decimalSubtract } from '@/lib/utils/decimal';
import { syncCardBalances } from './card-balance.service';

export interface TransferMovement {
  fromId: string;
  toId: string;
  sent: string;
  received: string;
}

export interface BalanceMoves {
  undo?: TransferMovement;
  apply?: TransferMovement;
}

type AccountForMove = { id: string; balance: string; account_class: string };

function moveOne(
  account: AccountForMove,
  balance: string,
  movement: TransferMovement,
  direction: 1 | -1
): string {
  const owed = account.account_class === 'debt';
  let next = balance;
  for (const [id, amount, leaving] of [
    [movement.fromId, movement.sent, true],
    [movement.toId, movement.received, false],
  ] as const) {
    if (id !== account.id) continue;
    const grows = (leaving === owed) === (direction === 1);
    next = grows ? decimalAdd(next, amount) : decimalSubtract(next, amount);
  }
  return next;
}

export function moveTransferBalances(
  tx: DbTransaction,
  workspaceId: string,
  moves: BalanceMoves,
  noteFor: (accountId: string) => string,
  now: Date
): Map<string, string> {
  const { accounts, accountHistory } = getActiveSchema();
  const ids = [
    ...new Set([moves.undo, moves.apply].flatMap((move) => (move ? [move.fromId, move.toId] : []))),
  ];
  const touched = tx
    .select({ id: accounts.id, balance: accounts.balance, account_class: accounts.account_class })
    .from(accounts)
    .where(
      and(
        inArray(accounts.id, ids),
        eq(accounts.workspace_id, workspaceId),
        isNull(accounts.deleted_at)
      )
    )
    .all();
  const cardBalances = syncCardBalances(tx, workspaceId, now);

  const balances = new Map<string, string>();
  for (const account of touched) {
    let balance = account.balance;
    if (moves.undo) balance = moveOne(account, balance, moves.undo, -1);
    if (moves.apply) balance = moveOne(account, balance, moves.apply, 1);
    balance = cardBalances.get(account.id) ?? balance;
    balances.set(account.id, balance);
    tx.update(accounts)
      .set({ balance, last_updated: now, updated_at: now })
      .where(and(eq(accounts.id, account.id), eq(accounts.workspace_id, workspaceId)))
      .run();
    tx.insert(accountHistory)
      .values({
        id: nanoid(),
        account_id: account.id,
        balance,
        notes: noteFor(account.id),
        recorded_at: now,
      })
      .run();
  }
  return balances;
}
