import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, auditLogs, categories, transactions, users, workspaces } from '@/db/schema';
import { transactionService } from '@/services';

const WS_ID = 'txn-retry-ws';
const OTHER_WS_ID = 'txn-retry-other-ws';
const ACCOUNT_ID = 'txn-retry-card';
const CATEGORY_ID = 'txn-retry-cat';
const KEY = 'entry-0123456789abcdef';

const owner = { id: 'txn-retry-owner', workspaceId: WS_ID, role: 'admin' };
const member = { id: 'txn-retry-member', workspaceId: WS_ID, role: 'member' };
const outsider = { id: 'txn-retry-outsider', workspaceId: OTHER_WS_ID, role: 'admin' };
const workspaceIds = [WS_ID, OTHER_WS_ID];

let postTransaction: typeof import('@/pages/api/transactions/index').POST;

async function resetFixtures(): Promise<void> {
  await db.delete(auditLogs).where(inArray(auditLogs.workspace_id, workspaceIds));
  await db.delete(transactions).where(inArray(transactions.workspace_id, workspaceIds));
  await db.delete(accounts).where(inArray(accounts.workspace_id, workspaceIds));
  await db.delete(categories).where(inArray(categories.workspace_id, workspaceIds));
  await db.delete(users).where(inArray(users.workspace_id, workspaceIds));
  await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
}

async function save(
  key: string | null,
  changes: Record<string, unknown> = {},
  user: typeof owner = owner
) {
  const suffix = user.workspaceId === WS_ID ? '' : '-other';
  const request = new Request('http://localhost/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key && { 'Idempotency-Key': key }) },
    body: JSON.stringify({
      type: 'expense',
      amount: '25.00',
      currency: 'USD',
      category_id: CATEGORY_ID + suffix,
      account_id: ACCOUNT_ID + suffix,
      transaction_date: '2026-01-15',
      description: 'Groceries',
      ...changes,
    }),
  });
  const context = { request, url: new URL(request.url), locals: { user, session: null } };
  const response = (await postTransaction(context as never)) as Response;
  return { status: response.status, body: await response.json() };
}

const savedRows = () =>
  db.select().from(transactions).where(inArray(transactions.workspace_id, workspaceIds));

async function cardBalance(): Promise<number> {
  const [card] = await db.select().from(accounts).where(eq(accounts.id, ACCOUNT_ID));
  return Number(card.balance);
}

describe('POST /api/transactions with an Idempotency-Key', () => {
  beforeAll(async () => {
    ({ POST: postTransaction } = await import('@/pages/api/transactions/index'));
  });

  beforeEach(async () => {
    await resetFixtures();
    await db
      .insert(workspaces)
      .values(workspaceIds.map((id) => ({ id, name: id, status: 'active' as const })));
    await db.insert(users).values(
      [owner, member, outsider].map((user) => ({
        id: user.id,
        workspace_id: user.workspaceId,
        email: `${user.id}@example.test`,
        name: user.id,
        role: user.role as 'admin' | 'member',
      }))
    );
    for (const user of [owner, outsider]) {
      const suffix = user === owner ? '' : '-other';
      await db.insert(accounts).values({
        id: ACCOUNT_ID + suffix,
        workspace_id: user.workspaceId,
        created_by_user_id: user.id,
        name: 'Card',
        type: 'credit_card',
        balance: '0',
        initial_balance: '0',
        currency: 'USD',
      });
      await db.insert(categories).values({
        id: CATEGORY_ID + suffix,
        workspace_id: user.workspaceId,
        created_by_user_id: user.id,
        name: 'Food',
        type: 'expense',
      });
    }
  });

  afterAll(resetFixtures);

  test('a retry after a lost response returns the saved transaction and moves the balance once', async () => {
    const before = await cardBalance();
    const lost = await save(KEY);
    const afterFirst = await cardBalance();
    const retried = await save(KEY);

    expect(Math.abs(afterFirst - before)).toBe(25);
    expect(retried).toEqual(lost);
    expect(retried.status).toBe(201);
    expect(await savedRows()).toHaveLength(1);
    expect(await cardBalance()).toBe(afterFirst);
  });

  test('two requests at the same time save one transaction', async () => {
    const [first, second] = await Promise.all([save(KEY), save(KEY)]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(await savedRows()).toHaveLength(1);
  });

  test.each([
    { amount: '26.00' },
    { description: 'Dinner' },
    { transaction_date: '2026-01-14' },
    { type: 'income' },
  ])('refuses the same key with changed content %j', async (changes) => {
    const saved = await save(KEY);
    const refused = await save(KEY, changes);

    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: 'DUPLICATE_TRANSACTION',
      details: { transaction_id: saved.body.data.id },
    });
    const rows = await savedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: '25.00', description: 'Groceries' });
  });

  test('does not bring back or repeat a transaction deleted before the retry', async () => {
    const saved = await save(KEY);
    await transactionService.delete(saved.body.data.id, WS_ID, owner.id);
    const refused = await save(KEY);

    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toBeUndefined();
    expect(await savedRows()).toHaveLength(1);
  });

  test('checks the request again on a retry', async () => {
    await save(KEY);
    await db.update(accounts).set({ status: 'closed' }).where(eq(accounts.id, ACCOUNT_ID));

    expect((await save(KEY)).body.error.code).toBe('ACCOUNT_CLOSED');
  });

  test('another user or workspace can use the same key', async () => {
    const results = [await save(KEY), await save(KEY, {}, member), await save(KEY, {}, outsider)];

    expect(results.map((result) => result.status)).toEqual([201, 201, 201]);
    expect(new Set(results.map((result) => result.body.data.id)).size).toBe(3);
  });

  test('identical purchases without a key both save', async () => {
    await save(null);
    await save(null);

    expect(await savedRows()).toHaveLength(2);
  });

  test('refuses a malformed key before saving', async () => {
    const refused = await save('short');

    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
    expect(await savedRows()).toHaveLength(0);
  });
});
