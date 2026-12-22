/** Server loaders for the workspace and members settings sections. */

import {
  DEFAULT_WORKSPACE_SETTINGS,
  type WorkspaceSettings,
} from '@/lib/constants/workspace-meta-keys';
import { workspaceService, workspaceMetaService, workspaceInvitationService } from '@/services';
import { logError } from '@/lib/utils';

export interface SettingsMember {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member' | 'super_admin';
  createdAt: string;
  mfaEnabled: boolean;
}

export interface SettingsInvitation {
  id: string;
  email: string;
  role: 'admin' | 'member';
  expiresAt: string;
  createdAt: string;
}

export interface WorkspaceSettingsData {
  id: string;
  name: string;
  createdAt: string;
  settings: Pick<
    WorkspaceSettings,
    'currency' | 'secondaryCurrency' | 'weekStart' | 'timezone' | 'hideDecimals'
  >;
}

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : String(value);

export async function loadWorkspaceSettings(
  workspaceId: string,
  { includeCurrencyLock = true } = {}
): Promise<{ workspace: WorkspaceSettingsData; canChangeCurrency: boolean }> {
  let workspace: WorkspaceSettingsData = {
    id: '',
    name: 'My Workspace',
    createdAt: new Date().toISOString(),
    settings: { ...DEFAULT_WORKSPACE_SETTINGS },
  };
  let canChangeCurrency = true;

  try {
    const found = await workspaceService.findById(workspaceId);
    if (found) {
      const settings = await workspaceMetaService.getSettings(workspaceId);
      workspace = {
        id: found.id,
        name: found.name,
        createdAt: toIso(found.created_at),
        settings: {
          currency: settings.currency,
          secondaryCurrency: settings.secondaryCurrency,
          weekStart: settings.weekStart,
          timezone: settings.timezone,
          hideDecimals: settings.hideDecimals,
        },
      };
      if (includeCurrencyLock) {
        canChangeCurrency = await workspaceMetaService.canChangeCurrencySettings(workspaceId);
      }
    }
  } catch (error) {
    logError('Failed to fetch workspace settings', error);
  }

  return { workspace, canChangeCurrency };
}

/** Members for everyone; pending invitations only for admins. */
export async function loadMembers(
  workspaceId: string,
  isAdmin: boolean
): Promise<{ members: SettingsMember[]; invitations: SettingsInvitation[] }> {
  let members: SettingsMember[] = [];
  let invitations: SettingsInvitation[] = [];

  try {
    const workspaceMembers = await workspaceService.getMembers(workspaceId);
    members = workspaceMembers.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      createdAt: toIso(member.created_at),
      mfaEnabled: member.mfaEnabled,
    }));

    if (isAdmin) {
      const pending = await workspaceInvitationService.findPendingByWorkspace(workspaceId);
      invitations = pending.map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        expiresAt: toIso(inv.expires_at),
        createdAt: toIso(inv.created_at),
      }));
    }
  } catch (error) {
    logError('Failed to fetch workspace members', error);
  }

  return { members, invitations };
}
