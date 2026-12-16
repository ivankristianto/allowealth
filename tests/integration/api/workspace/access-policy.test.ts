import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { APIContext } from 'astro';
import { eq, inArray } from 'drizzle-orm';
import { auditLogs, db, users, workspaces } from '@/db';
import type { AuthRole } from '@/lib/auth/types';
import { PATCH as changeRole } from '@/pages/api/admin/users/[id]/role';
import { DELETE as removeMember, GET as listMembers } from '@/pages/api/workspace/members';
import { PUT as updateSettings } from '@/pages/api/workspace/settings';

const home = 'access-policy-home';
const other = 'access-policy-other';
const member = 'access-policy-member';
const admin = 'access-policy-admin';
const otherAdmin = 'access-policy-other-admin';
const platformAdmin = 'access-policy-platform-admin';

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
});

afterAll(async () => {
  await db.delete(auditLogs).where(eq(auditLogs.user_id, platformAdmin));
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
