import { createHmac } from 'node:crypto';
import { auth } from '@/lib/auth/server';

const OWNER_TAG_LENGTH = 32;

export async function offlineCopyOwner(user: {
  id: string;
  workspaceId: string | null;
}): Promise<string> {
  return createHmac('sha256', (await auth.$context).secret)
    .update('offline-copy-owner')
    .update(JSON.stringify([user.id, user.workspaceId]))
    .digest('hex')
    .slice(0, OWNER_TAG_LENGTH);
}
