import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { APIContext } from 'astro';
import { eq, inArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { auditLogs, db, users, workspaces } from '@/db';
import { POST } from '@/pages/api/admin/users/[id]/reactivate';

const workspaceId = nanoid();
const adminId = nanoid();
const workspaceUserId = nanoid();
const systemUserId = nanoid();
const targetIds = [workspaceUserId, systemUserId];

function context(id: string, role: 'super_admin' | 'admin' = 'super_admin'): APIContext {
  return {
    params: { id },
    locals: { user: { id: adminId, role, workspaceId: role === 'admin' ? workspaceId : null } },
  } as unknown as APIContext;
}

describe('POST /api/admin/users/[id]/reactivate', () => {
  beforeAll(async () => {
    await db.insert(workspaces).values({ id: workspaceId, name: 'Household' });
    await db.insert(users).values([
      { id: adminId, email: `${adminId}@example.test`, name: 'Admin', role: 'super_admin' },
      ...targetIds.map((id) => ({
        id,
        email: `${id}@example.test`,
        name: 'Member',
        role: 'member' as const,
        workspace_id: id === workspaceUserId ? workspaceId : null,
        deleted_at: new Date(),
      })),
    ]);
  });

  afterAll(async () => {
    await db.delete(auditLogs).where(inArray(auditLogs.entity_id, targetIds));
    await db.delete(users).where(inArray(users.id, [adminId, ...targetIds]));
    await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
  });

  for (const [label, id, scope] of [
    ['workspace', workspaceUserId, workspaceId],
    ['system', systemUserId, null],
  ] as const) {
    test(`records one ${label} audit event for a successful reactivation`, async () => {
      expect((await POST(context(id, 'admin'))).status).toBe(403);
      expect((await POST(context(id))).status).toBe(200);
      expect((await POST(context(id))).status).toBe(400);

      const rows = await db.select().from(auditLogs).where(eq(auditLogs.entity_id, id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'admin_reactivate',
        entity_type: 'user',
        user_id: adminId,
        workspace_id: scope,
        new_value: JSON.stringify({ name: 'Member', email: `${id}@example.test` }),
      });
    });
  }
});
