import { afterAll, beforeAll, expect, it } from 'bun:test';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import { resetDb } from '@/db';
import { auditLogs } from '@/db/schema/sqlite';
import { setTestEnv } from '@/lib/env';
import { GET } from '@/pages/api/security/audit-logs';
import { createSetupSqlDatabase, seedWorkspaceUser } from '../../../helpers/setup-sql-db';

const dbPath = join(import.meta.dir, `security-audit-${nanoid(8)}.test.sqlite`);
const workspaceId = `ws-${nanoid(8)}`;
const userId = `usr-${nanoid(8)}`;
const otherWorkspaceId = `ws-${nanoid(8)}`;
const otherUserId = `usr-${nanoid(8)}`;
let testDb: ReturnType<typeof createSetupSqlDatabase>;

beforeAll(() => {
  testDb = createSetupSqlDatabase(dbPath);
  seedWorkspaceUser(testDb.db, { workspaceId, userId });
  seedWorkspaceUser(testDb.db, { workspaceId, userId: otherUserId });
  seedWorkspaceUser(testDb.db, { workspaceId: otherWorkspaceId, userId: `usr-${nanoid(8)}` });
  const rows = [
    {
      id: 'sample-import',
      action: 'update',
      entity_type: 'transaction',
      entity_id: 'sample-transaction',
      created_at: new Date('2024-01-15T10:00:00Z'),
      old_value: JSON.stringify({ amount: 80 }),
      new_value: JSON.stringify({ amount: 100 }),
      actor_token_id: 'sample-app-password-id',
      actor_token_kind: 'app_password',
      actor_token_name: 'Import, "nightly"\r\njob',
    },
    {
      id: 'sample-denial',
      action: 'token_denied',
      entity_type: 'mcp_token',
      entity_id: 'sample-oauth-id',
      created_at: new Date('2024-01-15T09:00:00Z'),
      new_value: JSON.stringify({ subject: 'tool:unknown' }),
      actor_token_id: 'sample-oauth-id',
      actor_token_kind: 'oauth',
      actor_token_name: ' \t=2+2',
    },
    {
      id: 'sample-login',
      action: 'login',
      entity_type: 'session',
      created_at: new Date('2024-01-15T08:00:00Z'),
    },
    {
      id: 'sample-revocation',
      action: 'delete',
      entity_type: 'app_password',
      entity_id: 'sample-revoked-password-id',
      created_at: new Date('2024-01-15T07:00:00Z'),
      actor_token_id: 'sample-token-with-no-name-id',
      actor_token_kind: 'app_password',
    },
  ] satisfies (typeof auditLogs.$inferInsert)[];
  testDb.db
    .insert(auditLogs)
    .values([
      ...rows.map((row) => ({ ...row, workspace_id: workspaceId, user_id: userId })),
      {
        id: 'sample-other-user',
        workspace_id: workspaceId,
        user_id: otherUserId,
        action: 'login',
        entity_type: 'session',
      },
      {
        id: 'sample-other-workspace',
        workspace_id: otherWorkspaceId,
        user_id: userId,
        action: 'login',
        entity_type: 'session',
      },
    ])
    .run();
  setTestEnv({ DATABASE_URL: dbPath });
  resetDb();
}, 30_000);

afterAll(() => {
  setTestEnv(null);
  resetDb();
  testDb?.cleanup();
});

it('downloads the security audit CSV with acting token attribution', async () => {
  const url = new URL('http://localhost/api/security/audit-logs');
  const response = await GET({
    request: new Request(url),
    url,
    locals: { user: { id: userId, workspaceId, role: 'member' } },
  } as Parameters<typeof GET>[0]);

  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
  expect(response.headers.get('Content-Disposition')).toMatch(
    /^attachment; filename="security-audit-\d{4}-\d{2}-\d{2}\.csv"$/
  );
  expect(await response.text()).toBe(
    [
      'Timestamp,Action,Entity Type,Entity ID,Details,Acting Token',
      '2024-01-15T10:00:00.000Z,Updated Transaction,Transaction,sample-transaction,Changed: amount,"Import, ""nightly""\r\njob (App Password)"',
      "2024-01-15T09:00:00.000Z,Permission Denied,mcp_token,,Record created,' \t=2+2 (OAuth)",
      '2024-01-15T08:00:00.000Z,Signed In,Session,,,',
      '2024-01-15T07:00:00.000Z,Deleted App Password,App Password,,,',
    ].join('\n')
  );
});
