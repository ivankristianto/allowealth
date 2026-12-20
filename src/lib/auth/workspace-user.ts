import type { AuthUser } from '@/lib/auth/types';

type WorkspaceActor = Pick<AuthUser, 'role' | 'workspaceId'>;
type WorkspaceMembership = { workspaceId: string; role: 'admin' | 'member' };

export type WorkspaceAuthUser = AuthUser & WorkspaceMembership;

export function hasWorkspace<T extends WorkspaceActor>(
  user: T | null | undefined
): user is T & WorkspaceMembership {
  return (
    (user?.role === 'admin' || user?.role === 'member') &&
    typeof user.workspaceId === 'string' &&
    user.workspaceId.trim() !== ''
  );
}

export function isWorkspaceAdmin(user: WorkspaceActor): boolean {
  return hasWorkspace(user) && user.role === 'admin';
}
