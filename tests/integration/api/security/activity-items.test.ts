import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import { resetDb } from '@/db';
import { auditLogs } from '@/db/schema/sqlite';
import { setTestEnv } from '@/lib/env';
import { renderPartialsAsProps } from '@/lib/test-helpers/render-partials';
import { GET } from '@/pages/api/security/activity';
import { createSetupSqlDatabase, seedWorkspaceUser } from '../../../helpers/setup-sql-db';

const dbPath = join(import.meta.dir, `security-activity-${nanoid(8)}.test.sqlite`);
const workspaceId = `ws-${nanoid(8)}`;
const userId = `usr-${nanoid(8)}`;
let testDb: ReturnType<typeof createSetupSqlDatabase>;

beforeAll(() => {
  testDb = createSetupSqlDatabase(dbPath);
  seedWorkspaceUser(testDb.db, { workspaceId, userId });
  testDb.db
    .insert(auditLogs)
    .values({
      id: 'sample-account',
      workspace_id: workspaceId,
      user_id: userId,
      action: 'create',
      entity_type: 'account',
      created_at: new Date(1000),
      new_value: JSON.stringify({ name: 'Savings' }),
    })
    .run();
  setTestEnv({ DATABASE_URL: dbPath });
  resetDb();
}, 30_000);

afterAll(() => {
  setTestEnv(null);
  resetDb();
  testDb?.cleanup();
});

function get(query: string, user: object | null = { id: userId, workspaceId, role: 'member' }) {
  const url = new URL(`http://localhost/api/security/activity?_render=html&${query}`);
  const request = new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  return GET({ request, url, locals: { user } } as Parameters<typeof GET>[0]);
}

describe('GET /api/security/activity', () => {
  it('refuses a missing session and a range it cannot read', async () => {
    expect((await get('before=2000.z&through=1.a', null)).status).toBe(401);
    expect((await get('before=2000.z')).status).toBe(400);
    expect((await get('before=nope&through=1.a')).status).toBe(400);
  });

  it('answers a range with an HTML fragment', async () => {
    const renderToString = renderPartialsAsProps();
    try {
      const response = await get('before=2000.z&through=1.a');

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toStartWith('text/html');
      expect(await response.text()).toContain('SecurityActivityItemsPartial.astro');
    } finally {
      renderToString.mockRestore();
    }
  });
});
