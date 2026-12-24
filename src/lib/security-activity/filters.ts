import type { AuditEntityType } from '@/lib/audit-log';
import { TOKEN_PARAM, parseTokenActivityFilter } from '@/lib/token-activity-filter';

export type ActivityGroup = 'access' | 'money' | 'blocked';
export type ActivityFilter = 'all' | ActivityGroup;

export const BLOCKED_ACTION = 'token_denied';

export const NOT_A_CHANGE = ['login', 'logout', 'admin_view', BLOCKED_ACTION];

const ENTITY_GROUPS: Record<AuditEntityType | 'api_key', Exclude<ActivityGroup, 'blocked'>> = {
  transaction: 'money',
  category: 'money',
  account: 'money',
  budget: 'money',
  recurring_template: 'money',
  recurring_occurrence: 'money',
  mcp_token: 'access',
  app_password: 'access',
  api_key: 'access',
  passkey: 'access',
  user: 'access',
  workspace: 'access',
  session: 'access',
  user_mfa: 'access',
};

export function activityGroup(action: string, entityType: string): ActivityGroup | null {
  if (action === BLOCKED_ACTION) return 'blocked';
  return Object.hasOwn(ENTITY_GROUPS, entityType)
    ? ENTITY_GROUPS[entityType as keyof typeof ENTITY_GROUPS]
    : null;
}

export function entityTypesIn(group: Exclude<ActivityGroup, 'blocked'>): string[] {
  return Object.keys(ENTITY_GROUPS).filter((entityType) => activityGroup('', entityType) === group);
}

export const ACTIVITY_FILTERS: ReadonlyArray<{ id: ActivityFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'access', label: 'Access' },
  { id: 'money', label: 'Money' },
  { id: 'blocked', label: 'Blocked' },
];

export interface ActivityCursor {
  at: number;
  id: string;
}

const CURSOR_PATTERN = /^(\d{1,15})\.([\w:-]{1,128})$/;

export function formatActivityCursor({ at, id }: ActivityCursor): string {
  return `${at}.${id}`;
}

export function parseActivityCursor(value: string | null): ActivityCursor | null {
  const match = value?.match(CURSOR_PATTERN);
  return match ? { at: Number(match[1]), id: match[2] } : null;
}

function parseActivityFilter(value: string | null): ActivityFilter {
  return ACTIVITY_FILTERS.find((filter) => filter.id === value)?.id ?? 'all';
}

const FILTER_PARAM = 'show';
const BEFORE_PARAM = 'before';

export interface ActivityView {
  filter: ActivityFilter;
  tokenId: string | null;
  before?: ActivityCursor | null;
}

export function activityParams({ filter, tokenId, before }: ActivityView): URLSearchParams {
  const params = new URLSearchParams();
  if (tokenId) params.set(TOKEN_PARAM, tokenId);
  if (filter !== 'all') params.set(FILTER_PARAM, filter);
  if (before) params.set(BEFORE_PARAM, formatActivityCursor(before));
  return params;
}

export function parseActivityView(url: URL) {
  return {
    filter: parseActivityFilter(url.searchParams.get(FILTER_PARAM)),
    tokenId: parseTokenActivityFilter(url),
    before: parseActivityCursor(url.searchParams.get(BEFORE_PARAM)),
  };
}

export function activityHref(view: ActivityView): string {
  const query = activityParams(view).toString();
  return `/settings/activity${query ? `?${query}` : ''}#recent-activity`;
}
