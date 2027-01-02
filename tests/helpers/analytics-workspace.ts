import type { APIContext } from 'astro';
import { inArray } from 'drizzle-orm';
import { accounts, categories, db, transactions, users, workspaceMeta, workspaces } from '@/db';
import type { AuthRole } from '@/lib/auth/types';
import { deriveAccountClass, type AccountType } from '@/lib/types/account';

export interface RouteUser {
  id: string;
  workspaceId: string | null;
  role: AuthRole;
}

export interface AnalyticsWorkspace {
  workspaceId: string;
  admin: RouteUser;
  member: RouteUser;
  bankAccountId: string;
  stockAccountId: string;
  expenseCategoryId: string;
}

/** A workspace on the shared test database: IDR primary, USD secondary, two accounts and March 2024 activity. */
export async function seedAnalyticsWorkspace(workspaceId: string): Promise<AnalyticsWorkspace> {
  const admin: RouteUser = { id: `${workspaceId}-admin`, workspaceId, role: 'admin' };
  const member: RouteUser = { id: `${workspaceId}-member`, workspaceId, role: 'member' };
  const bankAccountId = `${workspaceId}-bank`;
  const stockAccountId = `${workspaceId}-stock`;
  const expenseCategoryId = `${workspaceId}-groceries`;
  const incomeCategoryId = `${workspaceId}-salary`;

  await db.insert(workspaces).values({ id: workspaceId, name: `Household ${workspaceId}` });
  await db.insert(users).values(
    [admin, member].map((user) => ({
      id: user.id,
      workspace_id: workspaceId,
      name: user.id,
      role: user.role,
      email: `${user.id}@example.test`,
    }))
  );
  await db.insert(workspaceMeta).values([
    {
      id: `${workspaceId}-cur`,
      workspace_id: workspaceId,
      meta_key: 'currency',
      meta_value: 'IDR',
    },
    {
      id: `${workspaceId}-cur2`,
      workspace_id: workspaceId,
      meta_key: 'secondary_currency',
      meta_value: 'USD',
    },
  ]);
  const account = (
    id: string,
    name: string,
    type: AccountType,
    balance: string,
    currency: string
  ) => ({
    id,
    workspace_id: workspaceId,
    created_by_user_id: admin.id,
    name,
    type,
    account_class: deriveAccountClass(type),
    balance,
    initial_balance: balance,
    currency,
  });
  await db
    .insert(accounts)
    .values([
      account(bankAccountId, 'Everyday account', 'bank_account', '25000000', 'IDR'),
      account(stockAccountId, 'Index fund', 'stock', '1000', 'USD'),
    ]);
  await db.insert(categories).values([
    {
      id: expenseCategoryId,
      workspace_id: workspaceId,
      created_by_user_id: admin.id,
      name: 'Groceries',
      type: 'expense',
    },
    {
      id: incomeCategoryId,
      workspace_id: workspaceId,
      created_by_user_id: admin.id,
      name: 'Salary',
      type: 'income',
    },
  ]);
  const transaction = (
    id: string,
    type: 'expense' | 'income',
    amount: string,
    categoryId: string
  ) => ({
    id: `${workspaceId}-${id}`,
    workspace_id: workspaceId,
    created_by_user_id: admin.id,
    account_id: bankAccountId,
    category_id: categoryId,
    type,
    amount,
    currency: 'IDR',
    transaction_date: new Date('2024-03-10T05:00:00Z'),
  });
  await db
    .insert(transactions)
    .values([
      transaction('income', 'income', '20000000.00', incomeCategoryId),
      transaction('expense', 'expense', '7500000.50', expenseCategoryId),
    ]);

  return { workspaceId, admin, member, bankAccountId, stockAccountId, expenseCategoryId };
}

export async function removeAnalyticsWorkspaces(workspaceIds: string[]): Promise<void> {
  await db.delete(transactions).where(inArray(transactions.workspace_id, workspaceIds));
  await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
}

export function routeContext(
  user: RouteUser | null,
  method: string,
  path: string,
  options: {
    body?: unknown;
    params?: Record<string, string>;
    /** Permissions of the app password the request came with; omit for a signed-in session. */
    tokenPermissions?: readonly string[];
  } = {}
): APIContext {
  const url = new URL(path, 'http://localhost');
  return {
    request: new Request(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    url,
    params: options.params ?? {},
    locals: {
      ...(user ? { user } : {}),
      ...(options.tokenPermissions
        ? { appPassword: { tokenId: 'test-token', permissions: options.tokenPermissions } }
        : {}),
    },
  } as unknown as APIContext;
}

export async function dataOf<T>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}
