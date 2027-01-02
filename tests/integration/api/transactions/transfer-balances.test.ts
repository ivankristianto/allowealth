import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '@/db';
import {
  accountHistory,
  accounts,
  auditLogs,
  mcpAppPasswords,
  transactions,
  users,
  workspaces,
} from '@/db/schema';
import { resetCacheManager } from '@/lib/cache';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { McpAppPasswordService } from '@/services/mcp-app-password.service';

const WORKSPACE_ID = 'api-transfer-workspace';
const USER_ID = 'api-transfer-user';
const BANK = 'api-transfer-bank';
const POLICY = 'api-transfer-policy';
const TODAY = new Date().toISOString().slice(0, 10);

let appPasswordAuthentication: typeof import('@/middleware/app-password').appPasswordAuthentication;
let create: typeof import('@/pages/api/transactions/index').POST;
let transferForm: typeof import('@/pages/api/accounts/transfer').POST;
let remove: typeof import('@/pages/api/transactions/[id]').DELETE;
let token: string;

async function resetFixtures() {
  await db.delete(auditLogs).where(eq(auditLogs.workspace_id, WORKSPACE_ID));
  await db.delete(accountHistory).where(inArray(accountHistory.account_id, [BANK, POLICY]));
  await db.delete(transactions).where(eq(transactions.workspace_id, WORKSPACE_ID));
  await db.delete(accounts).where(eq(accounts.workspace_id, WORKSPACE_ID));
  await db.delete(mcpAppPasswords).where(eq(mcpAppPasswords.user_id, USER_ID));
  await db.delete(users).where(eq(users.id, USER_ID));
  await db.delete(workspaces).where(eq(workspaces.id, WORKSPACE_ID));
}

async function call(
  route: typeof create,
  method: string,
  path: string,
  { params = {}, body, key }: { params?: Record<string, string>; body?: unknown; key?: string } = {}
) {
  const url = new URL(`http://localhost${path}`);
  const context = {
    locals: {},
    params,
    url,
    isPrerendered: false,
    request: new Request(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(key && { 'Idempotency-Key': key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  } as never;
  const response = (await appPasswordAuthentication(context, async () =>
    route(context)
  )) as Response;
  return { status: response.status, body: await response.json() };
}

async function seed(
  opening: { id: string; balance: string; recorded: string }[],
  currency: 'IDR' | 'USD' = 'IDR'
) {
  await resetFixtures();
  resetCacheManager();
  clearRateLimitStore();
  await db.insert(workspaces).values({ id: WORKSPACE_ID, name: 'Transfers', status: 'active' });
  await db.insert(users).values({
    id: USER_ID,
    workspace_id: WORKSPACE_ID,
    email: 'api-transfer@example.com',
    name: 'Owner',
    role: 'admin',
  });
  for (const { id, balance, recorded } of opening) {
    await db.insert(accounts).values({
      id,
      workspace_id: WORKSPACE_ID,
      created_by_user_id: USER_ID,
      name: id,
      type: id === BANK ? 'bank_account' : 'insurance_cash_value',
      balance,
      currency,
    });
    await db.insert(accountHistory).values({
      id: `${id}-opening`,
      account_id: id,
      balance,
      recorded_at: new Date(`${recorded}T00:00:00Z`),
    });
  }
  ({ token } = await new McpAppPasswordService(db).create({
    userId: USER_ID,
    name: 'assistant',
    permissions: ['transactions:create', 'transactions:delete'],
    expiry: '30',
  }));
}

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const transfer = (key?: string, changes: Record<string, string> = {}) =>
  call(create, 'POST', '/api/transactions', {
    key,
    body: {
      type: 'transfer',
      amount: '300',
      currency: 'IDR',
      account_id: BANK,
      to_account_id: POLICY,
      transaction_date: TODAY,
      ...changes,
    },
  });

const storedBalances = async () =>
  (
    await db
      .select({ balance: accounts.balance })
      .from(accounts)
      .where(inArray(accounts.id, [BANK, POLICY]))
      .orderBy(accounts.id)
  ).map((row) => row.balance);

const linkedHistory = () =>
  db
    .select({
      account_id: accountHistory.account_id,
      balance: accountHistory.balance,
      change: accountHistory.balance_change,
      side: accountHistory.transfer_side,
      notes: accountHistory.notes,
    })
    .from(accountHistory)
    .where(
      and(
        inArray(accountHistory.account_id, [BANK, POLICY]),
        isNotNull(accountHistory.transaction_id)
      )
    )
    .orderBy(accountHistory.account_id);

async function balances() {
  const rows = await db
    .select({ id: accounts.id, balance: accounts.balance })
    .from(accounts)
    .where(eq(accounts.workspace_id, WORKSPACE_ID));
  return Object.fromEntries(rows.map((row) => [row.id, Number(row.balance)]));
}

describe('a transfer sent with an app password', () => {
  beforeAll(async () => {
    ({ appPasswordAuthentication } = await import('@/middleware/app-password'));
    ({ POST: create } = await import('@/pages/api/transactions/index'));
    ({ POST: transferForm } = await import('@/pages/api/accounts/transfer'));
    ({ DELETE: remove } = await import('@/pages/api/transactions/[id]'));
  });

  beforeEach(() =>
    seed([
      { id: BANK, balance: '1000', recorded: '2024-01-01' },
      { id: POLICY, balance: '200', recorded: '2024-01-01' },
    ])
  );

  afterAll(async () => {
    await resetFixtures();
    resetCacheManager();
  });

  test('moves both balances, says so, and takes them back on delete', async () => {
    const created = await transfer();

    expect(created.status).toBe(201);
    expect(await balances()).toEqual({ [BANK]: 700, [POLICY]: 500 });
    expect(created.body.data).toMatchObject({
      type: 'transfer',
      amount: '300',
      account: { id: BANK },
      toAccount: { id: POLICY },
      balance_updates: {
        from: { account_id: BANK, moved: true },
        to: { account_id: POLICY, moved: true },
      },
    });

    const { id } = created.body.data;
    const deleted = await call(remove, 'DELETE', `/api/transactions/${id}`, { params: { id } });
    expect(deleted.status).toBe(200);
    expect(await balances()).toEqual({ [BANK]: 1000, [POLICY]: 200 });
  });

  test('moves the money once when the request is retried', async () => {
    const first = await transfer('transfer-0123456789abcdef');
    const retried = await transfer('transfer-0123456789abcdef');

    expect(retried.status).toBe(201);
    expect(retried.body.data).toEqual(first.body.data);
    expect(await balances()).toEqual({ [BANK]: 700, [POLICY]: 500 });
  });

  test('moves two dollar accounts recorded weeks earlier, entered two days late', async () => {
    await seed(
      [
        { id: BANK, balance: '2400', recorded: daysAgo(40) },
        { id: POLICY, balance: '900', recorded: daysAgo(19) },
      ],
      'USD'
    );

    const created = await transfer(undefined, {
      amount: '350',
      currency: 'USD',
      transaction_date: daysAgo(2),
    });

    expect(created.status).toBe(201);
    expect(await balances()).toEqual({ [BANK]: 2050, [POLICY]: 1250 });
  });

  test('ends on the exact starting balances after an amount with cents is deleted', async () => {
    await seed(
      [
        { id: BANK, balance: '1234.56', recorded: '2024-01-01' },
        { id: POLICY, balance: '78.90', recorded: '2024-01-01' },
      ],
      'USD'
    );
    const created = await transfer(undefined, { amount: '45.67', currency: 'USD' });
    expect(await balances()).toEqual({ [BANK]: 1188.89, [POLICY]: 124.57 });

    const { id } = created.body.data;
    await call(remove, 'DELETE', `/api/transactions/${id}`, { params: { id } });

    expect((await storedBalances()).map((value) => Number(value).toFixed(2))).toEqual([
      '1234.56',
      '78.90',
    ]);
  });

  test('leaves the same balances and history as the Transfer form', async () => {
    const opening = [
      { id: BANK, balance: '1000.10', recorded: '2024-01-01' },
      { id: POLICY, balance: '200.20', recorded: '2024-01-01' },
    ];
    await seed(opening);
    const request = new Request('http://localhost/api/accounts/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromAccountId: BANK, toAccountId: POLICY, amount: '300.35' }),
    });
    const user = { id: USER_ID, workspaceId: WORKSPACE_ID, role: 'admin' };
    const response = await transferForm({
      request,
      url: new URL(request.url),
      locals: { user, session: null },
    } as never);
    expect(response.status).toBe(201);
    const form = { balances: await storedBalances(), history: await linkedHistory() };
    expect(form.history).toHaveLength(2);

    await seed(opening);
    expect((await transfer(undefined, { amount: '300.35' })).status).toBe(201);

    expect({ balances: await storedBalances(), history: await linkedHistory() }).toEqual(form);
  });
});
