/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { seedId, seedNow } from '../lib/run';
import { db } from '@/db';
import { auditLogs, passkey } from '@/db/schema';
import { and, eq, inArray } from 'drizzle-orm';

export async function seedPasskeys(adminUserId: string, memberUserId: string): Promise<void> {
  console.log('🔐 Seeding passkeys...');

  const now = seedNow();

  await db.insert(passkey).values([
    {
      id: seedId(),
      name: 'Dad MacBook Touch ID',
      publicKey: 'demo-passkey-public-key-admin',
      userId: adminUserId,
      credentialID: 'demo-passkey-credential-admin',
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: true,
      transports: 'internal',
      aaguid: 'demo-aaguid-admin',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: seedId(),
      name: 'Mom iPhone Face ID',
      publicKey: 'demo-passkey-public-key-member',
      userId: memberUserId,
      credentialID: 'demo-passkey-credential-member',
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      transports: 'internal',
      aaguid: 'demo-aaguid-member',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db
    .update(auditLogs)
    .set({ created_at: now })
    .where(
      and(
        eq(auditLogs.entity_type, 'passkey'),
        inArray(auditLogs.user_id, [adminUserId, memberUserId])
      )
    );

  console.log('✓ Created 2 demo passkeys');
}
