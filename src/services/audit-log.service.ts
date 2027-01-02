import { type Database, type IDatabase, getActiveSchema } from '@/db';
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  lte,
  max,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { sanitizeCellForCsv } from '@/lib/csv/sanitize-cell-for-csv';
import type { ActivityDay } from '@/lib/security-activity/day-chart';
import {
  BLOCKED_ACTION,
  NOT_A_CHANGE,
  activityGroup,
  entityTypesIn,
  type ActivityCursor,
  type ActivityFilter,
} from '@/lib/security-activity/filters';
import {
  foldEvents,
  type ActivityIcon,
  type ActivityItem,
  type ActivityPage,
} from '@/lib/security-activity/lines';
import {
  UNNAMED_APP,
  activityDetail,
  activityKind,
  activitySentence,
  activitySummary,
} from '@/lib/security-activity/wording';
import type { TokenActor } from '@/lib/token-actor';
import { addDaysISO, getCurrentDateISO, getStartOfDayInTimeZone } from '@/lib/utils/date';
const ACTION_LABELS: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  archive: 'Archived',
  restore: 'Restored',
  login: 'Signed In',
  logout: 'Signed Out',
  session_revoke: 'Device Signed Out',
  session_revoke_other: 'Other Devices Signed Out',
  password_change: 'Password Changed',
  profile_update: 'Profile Updated',
  email_change_request: 'Email Change Requested',
  email_change_cancel: 'Email Change Cancelled',
  theme_change: 'Theme Changed',
  account_link: 'Account Connected',
  account_unlink: 'Account Disconnected',
  member_invite: 'Member Invited',
  member_remove: 'Member Removed',
  admin_view: 'Viewed by Admin',
  admin_archive: 'Archived by Admin',
  admin_delete: 'Deleted by Admin',
  admin_deactivate: 'User Deactivated',
  admin_reactivate: 'User Reactivated',
  admin_role_change: 'Role Changed',
  mfa_setup_init: 'Two-step Setup Started',
  mfa_enable: 'Two-step Turned On',
  mfa_disable: 'Two-step Turned Off',
  mfa_backup_regenerate: 'Backup Codes Regenerated',
  'recurring_template.create': 'Recurring Transaction Created',
  'recurring_template.update': 'Recurring Transaction Updated',
  'recurring_template.pause': 'Recurring Transaction Paused',
  'recurring_template.resume': 'Recurring Transaction Resumed',
  'recurring_template.cancel': 'Recurring Transaction Canceled',
  'recurring_template.complete': 'Recurring Transaction Completed',
  'recurring_template.delete': 'Recurring Transaction Deleted',
  'recurring_occurrence.confirm': 'Recurring Occurrence Confirmed',
  'recurring_occurrence.skip': 'Recurring Occurrence Skipped',
  token_denied: 'Permission Denied',
};

const ENTITY_LABELS: Record<string, string> = {
  transaction: 'Transaction',
  category: 'Category',
  account: 'Account',
  budget: 'Budget',
  api_key: 'API Key',
  app_password: 'App Password',
  passkey: 'Passkey',
  recurring_template: 'Recurring Transaction',
  recurring_occurrence: 'Recurring Occurrence',
  user: 'User',
  workspace: 'Workspace',
  session: 'Session',
  user_mfa: 'Two-step Verification',
};

const TOKEN_KIND_LABELS: Record<TokenActor['kind'], string> = {
  app_password: 'App Password',
  oauth: 'OAuth',
};

const TOKEN_ENTITY_TYPES = new Set(['api_key', 'app_password', 'mcp_token']);

/**
 * Actions whose ACTION_LABEL already describes the entity,
 * so we omit the entity label in the UI.
 */
const SELF_DESCRIBING_ACTIONS = new Set([
  'login',
  'logout',
  'session_revoke',
  'session_revoke_other',
  'password_change',
  'profile_update',
  'email_change_request',
  'email_change_cancel',
  'theme_change',
  'account_link',
  'account_unlink',
  'member_invite',
  'member_remove',
  'admin_view',
  'admin_archive',
  'admin_delete',
  'admin_deactivate',
  'admin_reactivate',
  'admin_role_change',
  'mfa_setup_init',
  'mfa_enable',
  'mfa_disable',
  'mfa_backup_regenerate',
  'recurring_template.create',
  'recurring_template.update',
  'recurring_template.pause',
  'recurring_template.resume',
  'recurring_template.cancel',
  'recurring_template.complete',
  'recurring_template.delete',
  'recurring_occurrence.confirm',
  'recurring_occurrence.skip',
  'token_denied',
]);

export const UNNAMED_TOKEN_LABEL = 'this token';

const CHART_DAYS = 30;
const BLOCKED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const LINES_PER_PAGE = 20;
const ITEMS_PER_LINE = 20;
const ITEMS_PER_REQUEST = 50;
const READ_BATCH = 200;
const CSV_BATCH = 1000;

export interface ActivityScope {
  userId: string;
  workspaceId: string;
  timeZone: string;
}

export interface ActivityListOptions {
  filter: ActivityFilter;
  tokenId: string | null;
  before?: ActivityCursor | null;
}

export interface ActivityItemsPage {
  items: ActivityItem[];
  rest: { before: ActivityCursor; through: ActivityCursor } | null;
}

interface DailyChanges {
  days: ActivityDay[];
  appNames: string[];
}

interface BlockedRequests {
  count: number;
  appNames: string[];
}

export class AuditLogService {
  private get schema() {
    return getActiveSchema();
  }

  constructor(private db: Omit<IDatabase, 'select'> & Pick<Database, 'select'>) {}

  private ownRows(userId: string, workspaceId: string): SQL[] {
    const { auditLogs } = this.schema;
    return [eq(auditLogs.user_id, userId), eq(auditLogs.workspace_id, workspaceId)];
  }

  private olderThan({ at, id }: ActivityCursor): SQL[] {
    const { auditLogs } = this.schema;
    const date = new Date(at);
    return [
      lte(auditLogs.created_at, date),
      or(lt(auditLogs.created_at, date), lt(auditLogs.id, id))!,
    ];
  }

  private inFilter(filter: ActivityFilter): SQL[] {
    const { auditLogs } = this.schema;
    if (filter === 'all') return [];
    if (filter === 'blocked') return [eq(auditLogs.action, BLOCKED_ACTION)];
    return [
      ne(auditLogs.action, BLOCKED_ACTION),
      inArray(auditLogs.entity_type, entityTypesIn(filter)),
    ];
  }

  private get appIdentity(): SQL<string | null> {
    const { auditLogs } = this.schema;
    return sql`CASE WHEN ${auditLogs.actor_token_kind} = 'app_password' THEN ${auditLogs.actor_token_id} ELSE ${auditLogs.actor_token_name} END`;
  }

  private readEvents(conditions: SQL[], limit: number) {
    const { auditLogs } = this.schema;
    return this.db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entity_type,
        createdAt: auditLogs.created_at,
        oldValue: auditLogs.old_value,
        newValue: auditLogs.new_value,
        actorTokenKind: auditLogs.actor_token_kind,
        appIdentity: this.appIdentity,
        actorTokenName: auditLogs.actor_token_name,
      })
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.created_at), desc(auditLogs.id))
      .limit(limit);
  }

  private async *streamEvents(
    { userId, workspaceId, timeZone }: ActivityScope,
    { filter, tokenId, before }: ActivityListOptions
  ) {
    const { auditLogs } = this.schema;
    const scope = [...this.ownRows(userId, workspaceId), ...this.inFilter(filter)];
    if (tokenId) scope.push(eq(auditLogs.actor_token_id, tokenId));

    let cursor = before ?? null;
    while (true) {
      const rows = await this.readEvents(
        cursor ? [...scope, ...this.olderThan(cursor)] : scope,
        READ_BATCH
      );
      for (const row of rows) {
        cursor = { at: row.createdAt.getTime(), id: row.id };
        const isApp = row.actorTokenKind !== null || row.action === BLOCKED_ACTION;
        yield {
          ...row,
          cursor,
          day: getCurrentDateISO(timeZone, row.createdAt),
          kind: activityKind(row),
          actor: isApp ? `app:${row.appIdentity ?? UNNAMED_APP}` : 'you',
          actorName: isApp ? (row.actorTokenName ?? UNNAMED_APP) : 'You',
        };
      }
      if (rows.length < READ_BATCH) return;
    }
  }

  async listActivity(scope: ActivityScope, options: ActivityListOptions): Promise<ActivityPage> {
    const { folds, hasMore } = await foldEvents(this.streamEvents(scope, options), {
      maxFolds: LINES_PER_PAGE,
      maxShown: ITEMS_PER_LINE,
    });
    const clock = clockIn(scope.timeZone);
    const lines = folds.map(({ first, last, count: size, shown }) => ({
      day: first.day,
      sentence: activitySentence(first.actorName, first.kind, size),
      isBlocked: first.action === BLOCKED_ACTION,
      icon: iconFor(first.action, first.entityType),
      count: size,
      firstTime: clock.format(last.createdAt),
      lastTime: clock.format(first.createdAt),
      items: shown.map((event) => toItem(event, clock)),
      rest: size > shown.length ? { before: shown.at(-1)!.cursor, through: last.cursor } : null,
    }));
    return { lines, older: hasMore ? folds.at(-1)!.last.cursor : null };
  }

  async listActivityItems(
    { userId, workspaceId, timeZone }: ActivityScope,
    options: ActivityListOptions & { before: ActivityCursor; through: ActivityCursor }
  ): Promise<ActivityItemsPage> {
    const { auditLogs } = this.schema;
    const { through } = options;
    const throughDate = new Date(through.at);
    const conditions = [
      ...this.ownRows(userId, workspaceId),
      ...this.inFilter(options.filter),
      ...this.olderThan(options.before),
      gte(auditLogs.created_at, throughDate),
      or(sql`${auditLogs.created_at} > ${through.at}`, gte(auditLogs.id, through.id))!,
    ];
    if (options.tokenId) conditions.push(eq(auditLogs.actor_token_id, options.tokenId));

    const rows = await this.readEvents(conditions, ITEMS_PER_REQUEST + 1);
    const shown = rows.slice(0, ITEMS_PER_REQUEST);
    const last = shown.at(-1);
    const clock = clockIn(timeZone);
    return {
      items: shown.map((row) => toItem(row, clock)),
      rest:
        last && rows.length > shown.length
          ? { before: { at: last.createdAt.getTime(), id: last.id }, through }
          : null,
    };
  }

  async dailyChanges(
    { userId, workspaceId, timeZone }: ActivityScope,
    now: Date = new Date()
  ): Promise<DailyChanges> {
    const { auditLogs } = this.schema;
    const today = getCurrentDateISO(timeZone, now);
    const dates = Array.from({ length: CHART_DAYS }, (_, index) =>
      addDaysISO(today, index - CHART_DAYS + 1)
    );
    const starts = dates.map((date) => getStartOfDayInTimeZone(date, timeZone));
    const dayIndex = sql<number>`CASE ${sql.join(
      starts
        .slice(1)
        .map(
          (start, index) => sql`WHEN ${auditLogs.created_at} < ${start.getTime()} THEN ${index}`
        ),
      sql` `
    )} ELSE ${CHART_DAYS - 1} END`;
    const isApp = sql<number>`${auditLogs.actor_token_kind} IS NOT NULL`;

    const rows = await this.db
      .select({
        day: dayIndex.as('day_index'),
        isApp: isApp.as('is_app'),
        app: this.appIdentity.as('app_identity'),
        name: auditLogs.actor_token_name,
        latest: max(auditLogs.created_at),
        total: count(),
      })
      .from(auditLogs)
      .where(
        and(
          ...this.ownRows(userId, workspaceId),
          gte(auditLogs.created_at, starts[0]),
          lt(auditLogs.created_at, getStartOfDayInTimeZone(addDaysISO(today, 1), timeZone)),
          notInArray(auditLogs.action, NOT_A_CHANGE)
        )
      )
      .groupBy(sql`day_index`, sql`is_app`, sql`app_identity`)
      .orderBy(max(auditLogs.created_at));

    const days = dates.map((date) => ({ date, you: 0, apps: 0 }));
    const appNames = new Map<string | null, string>();
    for (const row of rows) {
      days[row.day][row.isApp ? 'apps' : 'you'] += row.total;
      if (row.isApp) appNames.set(row.app, row.name ?? UNNAMED_APP);
    }
    return { days, appNames: [...new Set(appNames.values())].sort() };
  }

  async recentlyBlocked(
    { userId, workspaceId }: ActivityScope,
    now: Date = new Date()
  ): Promise<BlockedRequests> {
    const { auditLogs } = this.schema;
    const rows = await this.db
      .select({
        app: this.appIdentity.as('app_identity'),
        name: auditLogs.actor_token_name,
        latest: max(auditLogs.created_at),
        total: count(),
      })
      .from(auditLogs)
      .where(
        and(
          ...this.ownRows(userId, workspaceId),
          eq(auditLogs.action, BLOCKED_ACTION),
          gte(auditLogs.created_at, new Date(now.getTime() - BLOCKED_WINDOW_MS))
        )
      )
      .groupBy(sql`app_identity`)
      .orderBy(desc(count()), auditLogs.actor_token_name);
    return {
      count: rows.reduce((sum, row) => sum + row.total, 0),
      appNames: [...new Set(rows.map((row) => row.name ?? UNNAMED_APP))],
    };
  }

  /** Heading name for one token's activity: its current name while it exists, else the name its events recorded. */
  async tokenActivityName(
    userId: string,
    workspaceId: string,
    tokenId: string,
    liveTokens: ReadonlyArray<{ id: string; name: string }>
  ): Promise<string> {
    const live = liveTokens.find((token) => token.id === tokenId);
    if (live) return live.name;

    const { auditLogs } = this.schema;
    const [row] = await this.db
      .select({ name: auditLogs.actor_token_name })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.user_id, userId),
          eq(auditLogs.workspace_id, workspaceId),
          eq(auditLogs.actor_token_id, tokenId)
        )
      )
      .orderBy(desc(auditLogs.created_at))
      .limit(1);
    return row?.name ?? UNNAMED_TOKEN_LABEL;
  }

  async *streamCsv(userId: string, workspaceId: string): AsyncGenerator<string> {
    const { auditLogs } = this.schema;
    yield ['Timestamp', 'Action', 'Entity Type', 'Entity ID', 'Details', 'Acting Token'].join(',');

    let cursor: ActivityCursor | null = null;
    while (true) {
      const rows = await this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entity_type,
          entityId: auditLogs.entity_id,
          createdAt: auditLogs.created_at,
          oldValue: auditLogs.old_value,
          newValue: auditLogs.new_value,
          actorTokenName: auditLogs.actor_token_name,
          actorTokenKind: auditLogs.actor_token_kind,
        })
        .from(auditLogs)
        .where(and(...this.ownRows(userId, workspaceId), ...(cursor ? this.olderThan(cursor) : [])))
        .orderBy(desc(auditLogs.created_at), desc(auditLogs.id))
        .limit(CSV_BATCH);

      if (rows.length > 0) {
        yield rows
          .map((row) => {
            const cells = [
              row.createdAt.toISOString(),
              AuditLogService.formatLabel(row.action, row.entityType),
              ENTITY_LABELS[row.entityType] ?? row.entityType,
              TOKEN_ENTITY_TYPES.has(row.entityType) ? '' : (row.entityId ?? ''),
              AuditLogService.summarizeChanges(row.oldValue, row.newValue),
              row.actorTokenName && row.actorTokenKind
                ? sanitizeCellForCsv(
                    `${row.actorTokenName} (${TOKEN_KIND_LABELS[row.actorTokenKind]})`
                  )
                : '',
            ];
            return `\n${cells.map(csvEscape).join(',')}`;
          })
          .join('');
      }
      if (rows.length < CSV_BATCH) return;
      const last: (typeof rows)[number] = rows[rows.length - 1];
      cursor = { at: last.createdAt.getTime(), id: last.id };
    }
  }

  static formatLabel(action: string, entityType: string): string {
    const actionLabel = ACTION_LABELS[action] ?? action;
    if (SELF_DESCRIBING_ACTIONS.has(action)) {
      return actionLabel;
    }
    const entityLabel = ENTITY_LABELS[entityType] ?? entityType;
    return `${actionLabel} ${entityLabel}`;
  }

  /**
   * Produce a short plain-text summary of what changed between old and new values.
   */
  static summarizeChanges(oldValue: string | null, newValue: string | null): string {
    try {
      const oldObj = oldValue ? (JSON.parse(oldValue) as Record<string, unknown>) : null;
      const newObj = newValue ? (JSON.parse(newValue) as Record<string, unknown>) : null;

      if (!oldObj && !newObj) return '';
      if (!oldObj) return 'Record created';
      if (!newObj) return 'Record removed';

      const changedKeys = Object.keys({ ...oldObj, ...newObj }).filter(
        (key) => JSON.stringify(oldObj[key]) !== JSON.stringify(newObj[key])
      );

      if (changedKeys.length === 0) return '';
      return `Changed: ${changedKeys.join(', ')}`;
    } catch {
      return '';
    }
  }
}

function clockIn(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
}

function toItem(
  row: {
    id: string;
    createdAt: Date;
    action: string;
    entityType: string;
    oldValue: string | null;
    newValue: string | null;
  },
  clock: Intl.DateTimeFormat
): ActivityItem {
  return {
    id: row.id,
    time: clock.format(row.createdAt),
    summary: activitySummary(activityKind(row)),
    detail: activityDetail(row),
  };
}

function iconFor(action: string, entityType: string): ActivityIcon {
  if (entityType === 'session') return 'sign-in';
  return activityGroup(action, entityType) ?? 'other';
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
