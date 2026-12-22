import { createHash } from 'node:crypto';

export function signInScope(parts: {
  userId: string;
  workspaceId: string;
  sessionId: string;
}): string {
  return createHash('sha256')
    .update(JSON.stringify([parts.userId, parts.workspaceId, parts.sessionId]))
    .digest('hex')
    .slice(0, 32);
}
