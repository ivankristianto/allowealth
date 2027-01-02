import { nanoid } from 'nanoid';
import * as schema from '@/db/schema/sqlite';
import { createMemoryDb, seedWorkspaceOwner, type MemoryDb } from '@/db/test-helpers/memory-db';
import type { Currency } from '@/lib/constants/currency';
import type { CategoryIntent } from '@/lib/enums';
import { deriveAccountClass, type AccountType } from '@/lib/types/account';

export interface FinanceFixture {
  memory: MemoryDb;
  workspaceId: string;
  userId: string;
  addCategory(input: {
    name: string;
    type?: 'expense' | 'income';
    intent?: CategoryIntent;
    income_source_type?: 'active' | 'passive' | 'other';
  }): string;
  addAccount(input: {
    name: string;
    type: AccountType;
    balance: string;
    currency?: Currency;
    lastUpdated?: string;
    openedAt?: string;
    status?: 'active' | 'closed';
  }): string;
  addTransaction(input: {
    type: 'expense' | 'income' | 'transfer';
    amount: string;
    date: string;
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    currency?: Currency;
    deleted?: boolean;
  }): string;
}

/** A workspace on an in-memory database with IDR as primary and USD as secondary currency. */
export function createFinanceFixture(
  workspaceId = 'ws-finance',
  memory: MemoryDb = createMemoryDb()
): FinanceFixture {
  const userId = `${workspaceId}-owner`;
  const { db } = memory;
  seedWorkspaceOwner(memory.raw, workspaceId, userId);
  db.insert(schema.workspaceMeta)
    .values([
      { id: nanoid(), workspace_id: workspaceId, meta_key: 'currency', meta_value: 'IDR' },
      {
        id: nanoid(),
        workspace_id: workspaceId,
        meta_key: 'secondary_currency',
        meta_value: 'USD',
      },
    ])
    .run();

  return {
    memory,
    workspaceId,
    userId,
    addCategory(input) {
      const id = nanoid();
      db.insert(schema.categories)
        .values({
          id,
          workspace_id: workspaceId,
          created_by_user_id: userId,
          name: input.name,
          type: input.type ?? 'expense',
          intent: input.intent ?? 'consumption',
          income_source_type: input.income_source_type ?? 'other',
        })
        .run();
      return id;
    },
    addAccount(input) {
      const id = nanoid();
      const openedAt = new Date(`${input.openedAt ?? input.lastUpdated ?? '2024-01-01'}T00:00:00Z`);
      db.insert(schema.accounts)
        .values({
          id,
          workspace_id: workspaceId,
          created_by_user_id: userId,
          name: input.name,
          type: input.type,
          account_class: deriveAccountClass(input.type),
          balance: input.balance,
          initial_balance: input.balance,
          currency: input.currency ?? 'IDR',
          status: input.status ?? 'active',
          last_updated: new Date(`${input.lastUpdated ?? '2024-01-01'}T00:00:00Z`),
          created_at: openedAt,
        })
        .run();
      db.insert(schema.accountHistory)
        .values({ id: nanoid(), account_id: id, balance: input.balance, recorded_at: openedAt })
        .run();
      return id;
    },
    addTransaction(input) {
      const id = nanoid();
      db.insert(schema.transactions)
        .values({
          id,
          workspace_id: workspaceId,
          created_by_user_id: userId,
          category_id: input.categoryId ?? null,
          account_id: input.accountId,
          to_account_id: input.toAccountId ?? null,
          type: input.type,
          amount: input.amount,
          currency: input.currency ?? 'IDR',
          transaction_date: new Date(`${input.date}T00:00:00Z`),
          deleted_at: input.deleted ? new Date() : null,
        })
        .run();
      return id;
    },
  };
}
