import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { APIContext } from 'astro';
import { eq, inArray } from 'drizzle-orm';
import { accounts, auditLogs, db, transactions, users, workspaces } from '@/db';
import type { AuthRole } from '@/lib/auth/types';
import { POST as reopenAccount } from '@/pages/api/accounts/[id]/reopen';
import { PATCH as transferOwner } from '@/pages/api/accounts/[id]/transfer-owner';
import { POST as saveOnboardingBudgets } from '@/pages/api/onboarding/budgets';
import { POST as skipFirstExpense } from '@/pages/api/onboarding/skip-first-expense';
import { POST as bulkTransactions } from '@/pages/api/transactions/bulk';
import { PATCH as changeRole } from '@/pages/api/admin/users/[id]/role';
import { DELETE as removeMember, GET as listMembers } from '@/pages/api/workspace/members';
import { PUT as updateSettings } from '@/pages/api/workspace/settings';

const home = 'access-policy-home';
const other = 'access-policy-other';
const member = 'access-policy-member';
const admin = 'access-policy-admin';
const otherAdmin = 'access-policy-other-admin';
const platformAdmin = 'access-policy-platform-admin';
const homeAccountId = 'access-policy-home-account';
const otherAccountId = 'access-policy-other-account';

function workspaceUser(id: string, workspaceId: string | null, role: AuthRole) {
  return { id, workspaceId, role };
}

const householdMember = workspaceUser(member, home, 'member');
const householdAdmin = workspaceUser(admin, home, 'admin');
const operator = workspaceUser(platformAdmin, null, 'super_admin');

function context(
  user: ReturnType<typeof workspaceUser>,
  method: string,
  path: string,
  body?: object,
  params = {}
): APIContext {
  const url = new URL(path, 'http://localhost');
  return {
    request: new Request(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    }),
    url,
    params,
    locals: { user },
  } as APIContext;
}

beforeAll(async () => {
  await db.insert(workspaces).values([
    { id: home, name: 'Policy household' },
    { id: other, name: 'Another household' },
  ]);
  await db.insert(users).values(
    [householdMember, householdAdmin, workspaceUser(otherAdmin, other, 'admin'), operator].map(
      (user) => ({
        id: user.id,
        workspace_id: user.workspaceId,
        name: user.id,
        role: user.role,
        email: `${user.id}@example.test`,
      })
    )
  );
  await db.insert(accounts).values([
    {
      id: homeAccountId,
      workspace_id: home,
      created_by_user_id: admin,
      name: 'Home account',
      balance: '100',
      currency: 'IDR',
      type: 'cash',
      status: 'closed',
    },
    {
      id: otherAccountId,
      workspace_id: other,
      created_by_user_id: otherAdmin,
      name: 'Other account',
      balance: '100',
      currency: 'IDR',
      type: 'cash',
      status: 'closed',
    },
  ]);
});

afterAll(async () => {
  await db.delete(auditLogs).where(inArray(auditLogs.workspace_id, [home, other]));
  await db.delete(transactions).where(inArray(transactions.workspace_id, [home, other]));
  await db.delete(workspaces).where(inArray(workspaces.id, [home, other]));
  await db.delete(users).where(eq(users.id, platformAdmin));
});

test('members can collaborate on preferences and only admins can rename the workspace', async () => {
  const path = '/api/workspace/settings';
  const sharedUpdate = await updateSettings(
    context(householdMember, 'PUT', path, { forecastAnnualRate: 5 })
  );
  expect(sharedUpdate.status).toBe(200);

  const denied = await updateSettings(
    context(householdMember, 'PUT', path, { name: 'Denied name', forecastAnnualRate: 6 })
  );
  expect(denied.status).toBe(403);

  const renamed = await updateSettings(context(householdAdmin, 'PUT', path, { name: 'Renamed' }));
  expect(renamed.status).toBe(200);
  expect(await renamed.json()).toMatchObject({
    data: { name: 'Renamed', settings: { forecastAnnualRate: 5 } },
  });
});

test('workspace members see their own roster and admins cannot remove a member elsewhere', async () => {
  const path = '/api/workspace/members';
  const roster = await listMembers(context(householdMember, 'GET', path));
  expect(roster.status).toBe(200);
  const result = await roster.json();
  expect(result.data.members.map((user: { id: string }) => user.id).sort()).toEqual([
    admin,
    member,
  ]);
  expect((await listMembers(context(operator, 'GET', path))).status).toBe(401);

  const removal = await removeMember(
    context(householdAdmin, 'DELETE', `${path}?memberId=${otherAdmin}`)
  );
  expect(removal.status).toBe(404);
  expect(await db.query.users.findFirst({ where: eq(users.id, otherAdmin) })).toMatchObject({
    deleted_at: null,
  });
});

test('only a platform admin can update a household role and the current role drives decisions', async () => {
  const path = '/api/admin/users/member/role';
  const change = (actor: typeof operator, role: AuthRole) =>
    changeRole(context(actor, 'PATCH', path, { role }, { id: member }));
  const renameAsCurrentUser = async () => {
    const row = await db.query.users.findFirst({ where: eq(users.id, member) });
    if (!row) throw new Error('Missing policy fixture');
    const actor = workspaceUser(row.id, row.workspace_id, row.role);
    return updateSettings(context(actor, 'PUT', '/api/workspace/settings', { name: 'Updated' }));
  };

  expect((await change(householdMember, 'admin')).status).toBe(403);
  expect((await change(householdAdmin, 'admin')).status).toBe(403);
  expect((await change(operator, 'super_admin')).status).toBe(400);
  expect((await renameAsCurrentUser()).status).toBe(403);

  expect((await change(operator, 'admin')).status).toBe(200);
  expect((await renameAsCurrentUser()).status).toBe(200);
  expect((await change(operator, 'member')).status).toBe(200);
  expect((await renameAsCurrentUser()).status).toBe(403);
});

test('account reopen and ownership transfer require an admin in the account workspace', async () => {
  const reopen = (actor: typeof operator, id: string) =>
    reopenAccount(context(actor, 'POST', '/api/accounts/id/reopen', undefined, { id }));
  const transfer = (actor: typeof operator, id: string, ownerId: string) =>
    transferOwner(
      context(actor, 'PATCH', '/api/accounts/id/transfer-owner', { owner_user_id: ownerId }, { id })
    );

  expect((await reopen(householdMember, homeAccountId)).status).toBe(403);
  expect((await reopen(householdAdmin, otherAccountId)).status).toBe(404);
  expect((await reopen(householdAdmin, homeAccountId)).status).toBe(200);
  expect((await transfer(householdMember, homeAccountId, member)).status).toBe(403);
  expect((await transfer(householdAdmin, otherAccountId, member)).status).toBe(404);
  expect((await transfer(householdAdmin, homeAccountId, otherAdmin)).status).toBe(404);
  expect((await transfer(householdAdmin, homeAccountId, member)).status).toBe(200);

  const account = (id: string) => db.query.accounts.findFirst({ where: eq(accounts.id, id) });
  expect(await account(homeAccountId)).toMatchObject({
    status: 'active',
    created_by_user_id: member,
  });
  expect(await account(otherAccountId)).toMatchObject({
    status: 'closed',
    created_by_user_id: otherAdmin,
  });
});

test('member bulk operations can change a shared transaction and leave other workspaces intact', async () => {
  const homeTransaction = 'access-policy-home-transaction';
  const otherTransaction = 'access-policy-other-transaction';
  const shared = {
    type: 'expense' as const,
    amount: '5',
    currency: 'IDR',
    transaction_date: new Date('2026-01-01T00:00:00Z'),
  };
  await db.insert(transactions).values([
    {
      ...shared,
      id: homeTransaction,
      workspace_id: home,
      created_by_user_id: admin,
      account_id: homeAccountId,
    },
    {
      ...shared,
      id: otherTransaction,
      workspace_id: other,
      created_by_user_id: otherAdmin,
      account_id: otherAccountId,
    },
  ]);

  const response = await bulkTransactions(
    context(householdMember, 'POST', '/api/transactions/bulk', {
      action: 'delete',
      ids: [homeTransaction, otherTransaction],
    })
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ data: { updated: 1, failed: 1 } });

  const transaction = (id: string) =>
    db.query.transactions.findFirst({ where: eq(transactions.id, id) });
  expect(await transaction(homeTransaction)).toMatchObject({ deleted_by_user_id: member });
  expect(await transaction(otherTransaction)).toMatchObject({ deleted_at: null });
});

test('platform administrators have no household onboarding actions', async () => {
  const budgets = await saveOnboardingBudgets(
    context(operator, 'POST', '/api/onboarding/budgets', { budgets: [], month: 1, year: 2027 })
  );
  const skip = await skipFirstExpense(
    context(operator, 'POST', '/api/onboarding/skip-first-expense')
  );

  expect(budgets.status).toBe(401);
  expect(skip.status).toBe(401);
});
