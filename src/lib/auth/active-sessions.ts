import { auth } from './server';

export async function listActiveUserSessions(userId: string) {
  const { internalAdapter } = await auth.$context;
  return internalAdapter.listSessions(userId, { onlyActiveSessions: true });
}
