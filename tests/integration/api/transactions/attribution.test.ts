import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  accounts,
  auditLogs,
  categories,
  mcpAppPasswords,
  transactions,
  users,
  workspaces,
} from '@/db/schema';
import type { PermissionGrant } from '@/lib/permissions/registry';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { runWithTokenActor } from '@/lib/token-actor';
import { McpAppPasswordService } from '@/services/mcp-app-password.service';

const WS_ID = 'txn-attr-ws';
const OTHER_WS_ID = 'txn-attr-other-ws';
const ADMIN_ID = 'txn-attr-admin';
const MEMBER_ID = 'txn-attr-member';
const OUTSIDER_ID = 'txn-attr-outsider';
const ACCOUNT_ID = 'txn-attr-acct';
const CATEGORY_ID = 'txn-attr-cat';

const appPasswordService = new McpAppPasswordService(db);

let postTransaction: typeof import('@/pages/api/transactions/index').POST;
let postBulk: typeof import('@/pages/api/transactions/bulk').POST;

async function resetFixtures(): Promise<void> {
  await db.delete(auditLogs).where(eq(auditLogs.workspace_id, WS_ID));
  await db.delete(transactions).where(eq(transactions.workspace_id, WS_ID));
  await db.delete(mcpAppPasswords).where(eq(mcpAppPasswords.workspace_id, WS_ID));
  await db.delete(accounts).where(eq(accounts.workspace_id, WS_ID));
  await db.delete(categories).where(eq(categories.workspace_id, WS_ID));
  await db.delete(users).where(eq(users.workspace_id, WS_ID));
  await db.delete(users).where(eq(users.workspace_id, OTHER_WS_ID));
  await db.delete(workspaces).where(eq(workspaces.id, WS_ID));
  await db.delete(workspaces).where(eq(workspaces.id, OTHER_WS_ID));
}

async function createToken(userId: string, grants: readonly PermissionGrant[]) {
  return appPasswordService.create({
    userId,
    name: `attr-token-${crypto.randomUUID().slice(0, 8)}`,
    permissions: [...grants],
    expiry: '30',
  });
}

async function callPostTransaction(
  token: string,
  role: 'admin' | 'member',
  body: Record<string, unknown>
): Promise<Response> {
  const verified = await appPasswordService.verify(token);
  if (!verified) throw new Error('Expected valid token');
  const request = new Request('http://localhost/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const context = {
    request,
    url: new URL(request.url),
    locals: {
      user: { id: verified.userId, workspaceId: verified.workspaceId, role },
      session: null,
      appPassword: { tokenId: verified.tokenId, permissions: verified.permissions },
    },
  };
  return runWithTokenActor(verified, () => postTransaction(context as never) as Promise<Response>);
}

async function callPostBulk(token: string, body: Record<string, unknown>): Promise<Response> {
  const verified = await appPasswordService.verify(token);
  if (!verified) throw new Error('Expected valid token');
  const request = new Request('http://localhost/api/transactions/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const context = {
    request,
    url: new URL(request.url),
    locals: {
      user: { id: verified.userId, workspaceId: verified.workspaceId, role: 'admin' },
      session: null,
      appPassword: { tokenId: verified.tokenId, permissions: verified.permissions },
    },
  };
  return runWithTokenActor(verified, () => postBulk(context as never) as Promise<Response>);
}

describe('POST /api/transactions single-token admin attribution and bulk permissions', () => {
  beforeAll(async () => {
    ({ POST: postTransaction } = await import('@/pages/api/transactions/index'));
    ({ POST: postBulk } = await import('@/pages/api/transactions/bulk'));
  });

  beforeEach(async () => {
    clearRateLimitStore();
    await resetFixtures();
    await db.insert(workspaces).values([
      { id: WS_ID, name: 'Household', status: 'active' },
      { id: OTHER_WS_ID, name: 'Other Household', status: 'active' },
    ]);
    await db.insert(users).values([
      {
        id: ADMIN_ID,
        workspace_id: WS_ID,
        email: 'owner-a@example.test',
        name: 'OwnerA',
        role: 'admin',
      },
      {
        id: MEMBER_ID,
        workspace_id: WS_ID,
        email: 'owner-b@example.test',
        name: 'OwnerB',
        role: 'member',
      },
      {
        id: OUTSIDER_ID,
        workspace_id: OTHER_WS_ID,
        email: 'outsider@example.test',
        name: 'Outsider',
        role: 'admin',
      },
    ]);
    await db.insert(accounts).values({
      id: ACCOUNT_ID,
      workspace_id: WS_ID,
      created_by_user_id: ADMIN_ID,
      name: 'Bank1 OwnerA',
      type: 'bank_account',
      balance: '1000',
      initial_balance: '1000',
      currency: 'USD',
    });
    await db.insert(categories).values({
      id: CATEGORY_ID,
      workspace_id: WS_ID,
      created_by_user_id: ADMIN_ID,
      name: 'Food',
      type: 'expense',
    });
  });

  afterAll(resetFixtures);

  const samplePayload = (createdByUserId?: string) => ({
    type: 'expense',
    amount: '25.00',
    currency: 'USD',
    category_id: CATEGORY_ID,
    account_id: ACCOUNT_ID,
    transaction_date: '2026-01-15',
    description: 'Groceries',
    ...(createdByUserId ? { created_by_user_id: createdByUserId } : {}),
  });

  test('admin token with transactions:attribute attributes a transaction to a same-workspace member and records acting token in audit log', async () => {
    const { token, appPassword } = await createToken(ADMIN_ID, [
      'transactions:create',
      'transactions:attribute',
    ]);

    const response = await callPostTransaction(token, 'admin', samplePayload(MEMBER_ID));
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      data: { id: string; created_by_token_id: string };
    };
    expect(body.data.created_by_token_id).toBe(appPassword.id);

    const [stored] = await db
      .select({
        createdByUserId: transactions.created_by_user_id,
        createdByTokenId: transactions.created_by_token_id,
      })
      .from(transactions)
      .where(eq(transactions.id, body.data.id));
    expect(stored).toEqual({
      createdByUserId: MEMBER_ID,
      createdByTokenId: appPassword.id,
    });

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entity_id, body.data.id));
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].actor_token_id).toBe(appPassword.id);
    expect(logs[0].actor_token_kind).toBe('app_password');
  });

  test('admin token without transactions:attribute is refused with APP_PASSWORD_PERMISSION_MISSING', async () => {
    const { token } = await createToken(ADMIN_ID, ['transactions:create']);

    const response = await callPostTransaction(token, 'admin', samplePayload(MEMBER_ID));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: 'APP_PASSWORD_PERMISSION_MISSING',
        details: { permission: 'transactions:attribute' },
      },
    });
  });

  test('non-admin member token is refused even with transactions:attribute', async () => {
    const { token } = await createToken(MEMBER_ID, [
      'transactions:create',
      'transactions:attribute',
    ]);

    const response = await callPostTransaction(token, 'member', samplePayload(ADMIN_ID));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'ADMIN_REQUIRED' },
    });
  });

  test('cross-workspace created_by_user_id is rejected with 403 FORBIDDEN', async () => {
    const { token } = await createToken(ADMIN_ID, [
      'transactions:create',
      'transactions:attribute',
    ]);

    const response = await callPostTransaction(token, 'admin', samplePayload(OUTSIDER_ID));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'FORBIDDEN' },
    });
  });

  test('POST /api/transactions/bulk allows delete with transactions:delete but requires transactions:update for bulk updates', async () => {
    const { token } = await createToken(ADMIN_ID, ['transactions:create', 'transactions:delete']);
    const created = await (await callPostTransaction(token, 'admin', samplePayload())).json();
    const txnId = (created as { data: { id: string } }).data.id;

    const updateDenied = await callPostBulk(token, {
      action: 'update_category',
      ids: [txnId],
      payload: { category_id: CATEGORY_ID },
    });
    expect(updateDenied.status).toBe(403);
    expect(await updateDenied.json()).toMatchObject({
      success: false,
      error: {
        code: 'APP_PASSWORD_PERMISSION_MISSING',
        details: { permission: 'transactions:update' },
      },
    });

    const deleted = await callPostBulk(token, { action: 'delete', ids: [txnId] });
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).data.updated).toBe(1);
  });
});
