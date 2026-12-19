import { safeParse } from 'valibot';
import type { IDatabase } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import {
  FIRE_SETTINGS_DEFAULTS,
  fireSettingsSchema,
  updateFireSettingsSchema,
  type FireSettings,
  type UpdateFireSettingsInput,
} from '@/lib/contracts/fire-analytics';
import { createLogger } from '@/lib/logger';
import { parseInput } from './base/parse-input';
import { WorkspaceMetaService } from './workspace-meta.service';

const log = createLogger('fire-settings');

/**
 * Workspace FIRE preferences, stored as one validated JSON value in `workspace_meta`
 * (`fire_settings`). It is a single small record per workspace that is only ever read whole,
 * which is what the meta store already does for workspace settings.
 */
export class FireSettingsService {
  private meta: WorkspaceMetaService;

  constructor(db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
  }

  /** Stored settings with defaults for anything unset. */
  async get(workspaceId: string): Promise<FireSettings> {
    const stored = await this.meta.get(workspaceId, WORKSPACE_META_KEYS.FIRE_SETTINGS);
    if (!stored) return { ...FIRE_SETTINGS_DEFAULTS };

    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      log.warn('stored FIRE settings are not JSON, using defaults', { workspaceId });
      return { ...FIRE_SETTINGS_DEFAULTS };
    }

    const result = safeParse(fireSettingsSchema, {
      ...FIRE_SETTINGS_DEFAULTS,
      ...(parsed as object),
    });
    if (!result.success) {
      log.warn('stored FIRE settings failed validation, using defaults', { workspaceId });
      return { ...FIRE_SETTINGS_DEFAULTS };
    }
    return result.output;
  }

  /** Merge `patch` into the stored settings; a field left out keeps its value. */
  async update(workspaceId: string, patch: UpdateFireSettingsInput): Promise<FireSettings> {
    const validPatch = parseInput(updateFireSettingsSchema, patch);
    const current = await this.get(workspaceId);
    const definedPatch = Object.fromEntries(
      Object.entries(validPatch).filter(([, value]) => value !== undefined)
    );
    const next = parseInput(fireSettingsSchema, { ...current, ...definedPatch });

    await this.meta.set(workspaceId, WORKSPACE_META_KEYS.FIRE_SETTINGS, JSON.stringify(next));
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return next;
  }
}
