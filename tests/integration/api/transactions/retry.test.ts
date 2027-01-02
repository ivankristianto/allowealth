import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import {
  accountHistory,
  accounts,
  auditLogs,
  categories,
  transactions,
  users,
  workspaces,
} from '@/db/schema';
import { closedCycles } from '@/lib/finance/card-cycles';
import { creditCardBillService, transactionService } from '@/services';
import { WorkspaceMetaService } from '@/services/workspace-meta.service';

const WS_ID = 'txn-retry-ws';
const OTHER_WS_ID = 'txn-retry-other-ws';
const ACCOUNT_ID = 'txn-retry-card';
const CATEGORY_ID = 'txn-retry-cat';
const KEY = 'entry-0123456789abcdef';
const BANK_ID = 'txn-retry-bank';
const SAVINGS_ID = 'txn-retry-savings';
const RUPIAH_ID = 'txn-retry-rupiah';
const CARD_TERMS = { statementDay: 17, dueDay: 2 };

const owner = { id: 'txn-retry-owner', workspaceId: WS_ID, role: 'admin' };
const member = { id: 'txn-retry-member', workspaceId: WS_ID, role: 'member' };
const outsider = { id: 'txn-retry-outsider', workspaceId: OTHER_WS_ID, role: 'admin' };
const workspaceIds = [WS_ID, OTHER_WS_ID];

let postTransaction: typeof import('@/pages/api/transactions/index').POST;
let postTransfer: typeof import('@/pages/api/accounts/transfer').POST;

async function resetFixtures(): Promise<void> {
  await db.delete(auditLogs).where(inArray(auditLogs.workspace_id, workspaceIds));
  await db.delete(transactions).where(inArray(transactions.workspace_id, workspaceIds));
  await db
    .delete(accountHistory)
    .where(
      inArray(
        accountHistory.account_id,
        db
          .select({ id: accounts.id })
          .from(accounts)
          .where(inArray(accounts.workspace_id, workspaceIds))
      )
    );
  await db.delete(accounts).where(inArray(accounts.workspace_id, workspaceIds));
  await db.delete(categories).where(inArray(categories.workspace_id, workspaceIds));
  await db.delete(users).where(inArray(users.workspace_id, workspaceIds));
  await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
}

async function post(
  route: typeof postTransaction,
  path: string,
  key: string | null,
  body: Record<string, unknown>,
  user: typeof owner
) {
  const request = new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key && { 'Idempotency-Key': key }) },
    body: JSON.stringify(body),
  });
  const context = { request, url: new URL(request.url), locals: { user, session: null } };
  const response = (await route(context as never)) as Response;
  return { status: response.status, body: await response.json() };
}

function save(
  key: string | null,
  changes: Record<string, unknown> = {},
  user: typeof owner = owner
) {
  const suffix = user.workspaceId === WS_ID ? '' : '-other';
  return post(
    postTransaction,
    '/api/transactions',
    key,
    {
      type: 'expense',
      amount: '25.00',
      currency: 'USD',
      category_id: CATEGORY_ID + suffix,
      account_id: ACCOUNT_ID + suffix,
      transaction_date: '2026-01-15',
      description: 'Groceries',
      ...changes,
    },
    user
  );
}

function transfer(
  key: string | null,
  changes: Record<string, unknown> = {},
  user: typeof owner = owner
) {
  const suffix = user.workspaceId === WS_ID ? '' : '-other';
  return post(
    postTransfer,
    '/api/accounts/transfer',
    key,
    { fromAccountId: BANK_ID + suffix, toAccountId: SAVINGS_ID + suffix, amount: '80', ...changes },
    user
  );
}

const savedRows = () =>
  db.select().from(transactions).where(inArray(transactions.workspace_id, workspaceIds));

async function balances(...ids: string[]): Promise<number[]> {
  const rows = await db.select().from(accounts).where(inArray(accounts.id, ids));
  return ids.map((id) => Number(rows.find((row) => row.id === id)?.balance));
}

const workspaceToday = () => new WorkspaceMetaService(db).getWorkspaceToday(WS_ID);

const cardBalance = async () => (await balances(ACCOUNT_ID))[0];

describe('saving with an Idempotency-Key', () => {
  beforeAll(async () => {
    ({ POST: postTransaction } = await import('@/pages/api/transactions/index'));
    ({ POST: postTransfer } = await import('@/pages/api/accounts/transfer'));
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
        account_class: 'debt',
        statement_day: CARD_TERMS.statementDay,
        due_day: CARD_TERMS.dueDay,
      });
      await db.insert(accounts).values(
        [
          { id: BANK_ID, balance: '100', currency: 'USD' as const },
          { id: SAVINGS_ID, balance: '10', currency: 'USD' as const },
          { id: RUPIAH_ID, balance: '0', currency: 'IDR' as const },
        ].map((account) => ({
          ...account,
          id: account.id + suffix,
          workspace_id: user.workspaceId,
          created_by_user_id: user.id,
          name: account.id,
          type: 'bank_account' as const,
        }))
      );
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

  describe('POST /api/accounts/transfer', () => {
    test('a retry moves the money once, even when the balance no longer covers it', async () => {
      const lost = await transfer(KEY);
      const retried = await transfer(KEY);

      expect(lost.status).toBe(201);
      expect(retried).toEqual(lost);
      expect(await savedRows()).toHaveLength(1);
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([20, 90]);
      const history = await db
        .select()
        .from(accountHistory)
        .where(eq(accountHistory.transaction_id, lost.body.data.transactionId));
      expect(history).toHaveLength(2);
    });

    test('a retried exchange moves each currency once', async () => {
      const exchange = { toAccountId: RUPIAH_ID, toAmount: '1300000' };
      const lost = await transfer(KEY, exchange);

      expect(await transfer(KEY, exchange)).toEqual(lost);
      expect(await savedRows()).toHaveLength(1);
      expect(await balances(BANK_ID, RUPIAH_ID)).toEqual([20, 1300000]);
    });

    test('a retried card payment pays the bill once', async () => {
      const todayIso = await workspaceToday();
      const [bill] = closedCycles(todayIso, CARD_TERMS, 1);
      await save(null, { amount: '80', transaction_date: bill.startDate });
      const payment = { toAccountId: ACCOUNT_ID, cardStatementDate: bill.statementDate };
      const lost = await transfer(KEY, payment);

      expect(lost.status).toBe(201);
      expect(await transfer(KEY, payment)).toEqual(lost);
      expect(await balances(BANK_ID, ACCOUNT_ID)).toEqual([20, 0]);
      const { cards } = await creditCardBillService.listStatements(WS_ID);
      expect(cards[0].bills.at(-1)).toMatchObject({ paid: '80.00', status: 'paid' });
    });

    test('two requests at the same time make one transfer', async () => {
      const [first, second] = await Promise.all([transfer(KEY), transfer(KEY)]);

      expect(first.status).toBe(201);
      expect(second).toEqual(first);
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([20, 90]);
    });

    test('a retry succeeds after the account was closed, but a new transfer does not', async () => {
      const lost = await transfer(KEY);
      await db.update(accounts).set({ status: 'closed' }).where(eq(accounts.id, BANK_ID));

      expect(await transfer(KEY)).toEqual(lost);
      expect((await transfer(`${KEY}-new`)).body.error.code).toBe('ACCOUNT_CLOSED');
    });

    test.each([
      { amount: '81' },
      { fromAccountId: ACCOUNT_ID },
      { toAccountId: ACCOUNT_ID },
      { toAccountId: RUPIAH_ID, toAmount: '1300000' },
      { notes: 'Rent' },
      { toAccountId: ACCOUNT_ID, cardStatementDate: '2026-01-17' },
    ])('refuses the same key with changed content %j', async (changes) => {
      const saved = await transfer(KEY);
      const refused = await transfer(KEY, changes);

      expect(refused.status).toBe(409);
      expect(refused.body.error).toMatchObject({
        code: 'DUPLICATE_TRANSACTION',
        details: { transaction_id: saved.body.data.transactionId },
      });
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([20, 90]);
    });

    test('refuses a changed received amount or bill', async () => {
      const exchange = { toAccountId: RUPIAH_ID, toAmount: '1300000' };
      await transfer(KEY, exchange);
      const [older, latest] = closedCycles(await workspaceToday(), CARD_TERMS, 2);
      const payment = { toAccountId: ACCOUNT_ID, cardStatementDate: latest.statementDate };
      await transfer(`${KEY}-card`, payment);

      const refused = [
        await transfer(KEY, { ...exchange, toAmount: '1300001' }),
        await transfer(`${KEY}-card`, { ...payment, cardStatementDate: older.statementDate }),
      ];
      expect(refused.map((result) => result.status)).toEqual([409, 409]);
      expect(await savedRows()).toHaveLength(2);
    });

    test('does not repeat a transfer deleted before the retry', async () => {
      const saved = await transfer(KEY);
      await transactionService.delete(saved.body.data.transactionId, WS_ID, owner.id);
      const refused = await transfer(KEY);

      expect(refused.status).toBe(409);
      expect(refused.body.error.details).toBeUndefined();
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([100, 10]);
    });

    test('other keys, users, workspaces and requests without a key each make their own', async () => {
      const small = { amount: '5' };
      const results = [
        await transfer(KEY, small),
        await transfer(`${KEY}-2`, small),
        await transfer(KEY, small, member),
        await transfer(KEY, small, outsider),
        await transfer(null, small),
        await transfer(null, small),
      ];

      expect(results.map((result) => result.status)).toEqual(Array(6).fill(201));
      expect(await savedRows()).toHaveLength(6);
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([75, 35]);
    });

    test('refuses a malformed key before moving money', async () => {
      const refused = await transfer('short');

      expect(refused.status).toBe(400);
      expect(refused.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
      expect(await balances(BANK_ID, SAVINGS_ID)).toEqual([100, 10]);
    });
  });
});
