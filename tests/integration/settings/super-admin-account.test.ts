/**
 * A super admin opens their own Profile and Sign-in sections. The loaders behind those pages
 * must return only the super admin's rows, and app passwords must stay out of reach.
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import { resetDb } from '@/db';
import * as schema from '@/db/schema/sqlite';
import * as realAuthServer from '@/lib/auth/server';
import { setTestEnv } from '@/lib/env';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import { createSetupSqlDatabase, seedWorkspaceUser } from '../../helpers/setup-sql-db';

// The session says two-step is on, so the backup-code count shows whose codes were read.
// The plugin keeps the codes encrypted and the loader reads them through its API, keyed on user id.
const backupCodesByUser = new Map<string, string[]>();
mockModuleForFile('@/lib/auth/server', realAuthServer, () => ({
  auth: {
    api: {
      getSession: async () => ({ user: { twoFactorEnabled: true } }),
      viewBackupCodes: async ({ body }: { body: { userId: string } }) => {
        const backupCodes = backupCodesByUser.get(body.userId);
        if (!backupCodes) throw new Error('Backup codes not enabled');
        return { status: true, backupCodes };
      },
    },
  },
}));

const DB_PATH = join(import.meta.dir, `super-admin-account-${nanoid(8)}.test.sqlite`);
const testDb = createSetupSqlDatabase(DB_PATH);
const { db } = testDb;

const superAdminId = `usr-${nanoid(8)}`;
const memberId = `usr-${nanoid(8)}`;
const unreadableCodesUserId = `usr-${nanoid(8)}`;
const workspaceId = `ws-${nanoid(8)}`;

function seedAuthUser(id: string, email: string): void {
  db.insert(schema.user).values({ id, name: id, email }).run();
  db.insert(schema.passkey)
    .values({
      id: `pk-${id}`,
      name: `Passkey of ${id}`,
      publicKey: 'public-key',
      userId: id,
      credentialID: `cred-${id}`,
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
    })
    .run();
}

beforeAll(() => {
  const now = new Date();
  seedWorkspaceUser(db, { workspaceId, userId: memberId });
  db.insert(schema.users)
    .values({
      id: superAdminId,
      workspace_id: null,
      email: `${superAdminId}@example.test`,
      name: 'Super Admin',
      role: 'super_admin',
      created_at: now,
      updated_at: now,
    })
    .run();
  seedAuthUser(superAdminId, `${superAdminId}@example.test`);
  seedAuthUser(memberId, `${memberId}@example.test`);
  db.insert(schema.account)
    .values({
      id: `google-${memberId}`,
      accountId: 'google-member',
      providerId: 'google',
      userId: memberId,
    })
    .run();
  db.insert(schema.twoFactor)
    .values({
      id: `2fa-${memberId}`,
      secret: 'secret',
      backupCodes: 'encrypted-by-the-plugin',
      userId: memberId,
    })
    .run();
  backupCodesByUser.set(memberId, ['a', 'b', 'c']);
  seedAuthUser(unreadableCodesUserId, `${unreadableCodesUserId}@example.test`);
  db.insert(schema.twoFactor)
    .values({
      id: `2fa-${unreadableCodesUserId}`,
      secret: 'secret',
      backupCodes: 'not-decryptable',
      userId: unreadableCodesUserId,
    })
    .run();
  setTestEnv({ DATABASE_URL: DB_PATH });
  resetDb();
});

afterAll(() => {
  setTestEnv(null);
  resetDb();
  testDb.cleanup();
});

describe('super admin account sections', () => {
  it('lists only the super admin passkeys', async () => {
    const { loadPasskeys } = await import('@/lib/settings/security-data');

    const passkeys = await loadPasskeys(superAdminId);

    expect(passkeys?.map((passkey) => passkey.id)).toEqual([`pk-${superAdminId}`]);
  });

  it('shows none of another user Google link or two-step state', async () => {
    const { loadSignInMethods } = await import('@/lib/settings/security-data');

    const { connectedAccounts, mfaStatus } = await loadSignInMethods(
      { id: superAdminId, workspaceId: null },
      new Headers()
    );

    expect(connectedAccounts).toEqual([
      expect.objectContaining({ provider: 'Google', connected: false, accountId: undefined }),
    ]);
    expect(mfaStatus.backupCodesRemaining).toBe(0);

    // The same loader finds the member's link and codes, so the empty result above is scoping.
    const member = await loadSignInMethods({ id: memberId, workspaceId }, new Headers());
    expect(member.connectedAccounts[0]).toMatchObject({ connected: true });
    expect(member.mfaStatus.backupCodesRemaining).toBe(3);
  });

  it('still renders two-step as on when the backup codes cannot be read', async () => {
    const { loadSignInMethods } = await import('@/lib/settings/security-data');

    const { mfaStatus } = await loadSignInMethods(
      { id: unreadableCodesUserId, workspaceId: null },
      new Headers()
    );

    expect(mfaStatus).toEqual({ enabled: true, backupCodesRemaining: 0, hasBackupCodes: false });
  });

  it('lists none of another user app passwords', async () => {
    const { mcpAppPasswordService } = await import('@/services/mcp-app-password.service');
    const { loadAppPasswords } = await import('@/lib/settings/security-data');
    await mcpAppPasswordService.create({
      userId: memberId,
      name: 'Member agent',
      permissions: ['*:read'],
      expiry: '30',
    });

    const { appPasswords, limitCategories } = await loadAppPasswords({
      id: superAdminId,
      workspaceId: null,
    });

    expect(appPasswords).toEqual([]);
    expect(limitCategories).toEqual([]);
  });

  it('refuses an app password for a super admin, which is why Apps stays hidden', async () => {
    const { mcpAppPasswordService } = await import('@/services/mcp-app-password.service');

    await expect(
      mcpAppPasswordService.create({
        userId: superAdminId,
        name: 'Admin agent',
        permissions: ['*:read'],
        expiry: '30',
      })
    ).rejects.toMatchObject({ code: 'NO_WORKSPACE' });
  });
});
