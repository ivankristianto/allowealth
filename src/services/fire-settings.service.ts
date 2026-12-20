import { and, eq, inArray, isNull } from 'drizzle-orm';
import { safeParse } from 'valibot';
import { getActiveSchema, type IDatabase } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import {
  FIRE_SETTINGS_DEFAULTS,
  MAX_CLASSIFICATION_REVIEWS,
  fireSettingsSchema,
  updateFireSettingsSchema,
  type FireSettings,
  type UpdateFireSettingsInput,
} from '@/lib/contracts/fire-analytics';
import { classificationReviewKey } from '@/lib/fire/classification-review-key';
import { createLogger } from '@/lib/logger';
import { parseInput } from './base/parse-input';
import { ServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

const log = createLogger('fire-settings');

function defaults(): FireSettings {
  return { ...FIRE_SETTINGS_DEFAULTS, classification_reviewed: [] };
}

// One Bun process serves every request, so a per-workspace queue makes each read-modify-write
// of the record atomic: a plan save, a kept row and a dropped review cannot overwrite each other.
const writeQueues = new Map<string, Promise<unknown>>();
function serialized<T>(workspaceId: string, write: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(workspaceId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(write);
  writeQueues.set(workspaceId, next);
  void next
    .catch(() => undefined)
    .finally(() => {
      if (writeQueues.get(workspaceId) === next) writeQueues.delete(workspaceId);
    });
  return next;
}

function parseReviewKey(key: string): { kind: 'category' | 'account'; id: string } {
  const [kind, id = ''] = key.split(':');
  return { kind: kind === 'category' ? 'category' : 'account', id };
}

/**
 * Workspace FIRE preferences: one validated JSON value in `workspace_meta` (`fire_settings`),
 * a small record that is only ever read whole.
 */
export class FireSettingsService {
  private meta: WorkspaceMetaService;
  private schema = getActiveSchema();

  constructor(private db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
  }

  /** Stored settings with defaults for anything unset. */
  async get(workspaceId: string): Promise<FireSettings> {
    const stored = await this.meta.get(workspaceId, WORKSPACE_META_KEYS.FIRE_SETTINGS);
    if (!stored) return defaults();

    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      log.warn('stored FIRE settings are not JSON, using defaults', { workspaceId });
      return defaults();
    }

    const result = safeParse(fireSettingsSchema, {
      ...defaults(),
      ...(parsed as object),
    });
    if (!result.success) {
      log.warn('stored FIRE settings failed validation, using defaults', { workspaceId });
      return defaults();
    }
    return result.output;
  }

  /**
   * Merge `patch` into the stored settings; a field left out keeps its value. `keep_classification`
   * adds one review, after checking the row still has the classification it keeps.
   */
  async update(workspaceId: string, patch: UpdateFireSettingsInput): Promise<FireSettings> {
    const { keep_classification: keep, ...fields } = parseInput(updateFireSettingsSchema, patch);
    return serialized(workspaceId, async () => {
      const current = await this.get(workspaceId);
      const definedPatch = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined)
      );
      const reviewed = keep
        ? await this.withReview(workspaceId, current.classification_reviewed, keep)
        : current.classification_reviewed;
      const next = parseInput(fireSettingsSchema, {
        ...current,
        ...definedPatch,
        classification_reviewed: reviewed,
      });
      await this.write(workspaceId, next);
      return next;
    });
  }

  /** Drops a kept classification-check row once it leaves the classification it was kept as. */
  async forgetClassificationReview(workspaceId: string, key: string): Promise<void> {
    await serialized(workspaceId, async () => {
      const current = await this.get(workspaceId);
      if (!current.classification_reviewed.includes(key)) return;
      await this.write(workspaceId, {
        ...current,
        classification_reviewed: current.classification_reviewed.filter((stored) => stored !== key),
      });
    });
  }

  private async write(workspaceId: string, settings: FireSettings): Promise<void> {
    await this.meta.set(workspaceId, WORKSPACE_META_KEYS.FIRE_SETTINGS, JSON.stringify(settings));
    await invalidateTags([CacheTags.workspace(workspaceId)]);
  }

  /** Stored reviews whose rows still hold the kept classification, plus `key` once checked. */
  private async withReview(workspaceId: string, stored: string[], key: string): Promise<string[]> {
    const live = await this.liveReviewKeys(workspaceId, [...stored, key]);
    if (!live.has(key)) {
      throw new ServiceError(
        ServiceErrorCode.CONFLICT,
        'This changed since the report loaded. Reload the page to see how it counts now.',
        409
      );
    }
    const next = [...new Set([...stored.filter((stored) => live.has(stored)), key])];
    if (next.length > MAX_CLASSIFICATION_REVIEWS) {
      throw new ServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        `At most ${MAX_CLASSIFICATION_REVIEWS} rows can be kept as they are.`,
        400
      );
    }
    return next;
  }

  /**
   * The keys whose category is still everyday spending or account still Other. A closed account
   * or a deleted (inactive) category keeps its review, since both can be restored; a deleted
   * account drops it.
   */
  private async liveReviewKeys(workspaceId: string, keys: string[]): Promise<Set<string>> {
    const ids = (kind: 'category' | 'account') =>
      keys.map(parseReviewKey).flatMap((parsed) => (parsed.kind === kind ? [parsed.id] : []));
    const { categories, accounts } = this.schema;
    const categoryIds = ids('category');
    const accountIds = ids('account');
    const [liveCategories, liveAccounts] = await Promise.all([
      categoryIds.length === 0
        ? []
        : this.db
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(
                eq(categories.workspace_id, workspaceId),
                inArray(categories.id, categoryIds),
                eq(categories.intent, 'consumption')
              )
            ),
      accountIds.length === 0
        ? []
        : this.db
            .select({ id: accounts.id })
            .from(accounts)
            .where(
              and(
                eq(accounts.workspace_id, workspaceId),
                inArray(accounts.id, accountIds),
                eq(accounts.type, 'other'),
                isNull(accounts.deleted_at)
              )
            ),
    ]);
    return new Set([
      ...liveCategories.map((row: { id: string }) => classificationReviewKey('category', row.id)),
      ...liveAccounts.map((row: { id: string }) => classificationReviewKey('account', row.id)),
    ]);
  }
}
