import type { AuditAction } from '@/lib/audit-log';
import { isValidCurrency } from '@/lib/constants/currency';
import { formatExactCurrency } from '@/lib/formatting/currency';
import { PERMISSIONS } from '@/lib/permissions/registry';
import { addDaysISO } from '@/lib/utils/date';
import { BLOCKED_ACTION } from './filters';

export const UNNAMED_APP = 'A connected app';

const CSV_IMPORT_KIND = 'csv_import';

type EntityAction = 'create' | 'update' | 'delete' | 'archive' | 'restore';
type Wording = readonly [once: string, repeated: (count: number) => string];

const times = (phrase: string): Wording => [phrase, (count) => `${phrase} ${count} times`];
const counted = (verb: string, one: string, many: string, article = 'a'): Wording => [
  `${verb} ${article} ${one}`,
  (count) => `${verb} ${count.toLocaleString('en-US')} ${many}`,
];

const ENTITY_VERBS: Record<EntityAction, string> = {
  create: 'added',
  update: 'changed',
  delete: 'deleted',
  archive: 'archived',
  restore: 'restored',
};

const ENTITY_NOUNS: Record<string, readonly [one: string, many: string, article?: string]> = {
  transaction: ['transaction', 'transactions'],
  category: ['category', 'categories'],
  account: ['account', 'accounts', 'an'],
  budget: ['budget', 'budgets'],
  passkey: ['passkey', 'passkeys'],
  app_password: ['app password', 'app passwords', 'an'],
  api_key: ['API key', 'API keys', 'an'],
  workspace: ['workspace', 'workspaces'],
};

const SPECIFIC_WORDING: Record<string, Wording> = {
  [CSV_IMPORT_KIND]: ['imported transactions from a file', (count) => `imported ${count} files`],
  'update:passkey': counted('renamed', 'passkey', 'passkeys'),
  'create:app_password': counted('created', 'app password', 'app passwords', 'an'),
  'delete:app_password': counted('revoked', 'app password', 'app passwords', 'an'),
};

const ACTION_WORDING: Record<Exclude<AuditAction, EntityAction>, Wording> = {
  login: times('signed in'),
  logout: times('signed out'),
  session_revoke: counted('signed out', 'device', 'devices'),
  session_revoke_other: times('signed out all other devices'),
  password_change: times('changed the password'),
  profile_update: times('updated the profile'),
  email_change_request: times('asked to change the email address'),
  email_change_cancel: counted('cancelled', 'email change', 'email changes', 'an'),
  theme_change: times('changed the theme'),
  account_link: counted('connected', 'sign-in account', 'sign-in accounts'),
  account_unlink: counted('disconnected', 'sign-in account', 'sign-in accounts'),
  member_invite: counted('invited', 'member', 'members'),
  member_remove: counted('removed', 'member', 'members'),
  admin_view: times('viewed the workspace as an administrator'),
  admin_archive: times('archived the workspace as an administrator'),
  admin_delete: times('deleted the workspace as an administrator'),
  admin_deactivate: counted('deactivated', 'member', 'members'),
  admin_reactivate: counted('reactivated', 'member', 'members'),
  admin_role_change: times("changed a member's role"),
  mfa_setup_init: times('started two-step verification setup'),
  mfa_enable: times('turned on two-step verification'),
  mfa_disable: times('turned off two-step verification'),
  mfa_backup_regenerate: times('made new backup codes'),
  'recurring_template.create': counted('added', 'recurring item', 'recurring items'),
  'recurring_template.update': counted('changed', 'recurring item', 'recurring items'),
  'recurring_template.pause': counted('paused', 'recurring item', 'recurring items'),
  'recurring_template.resume': counted('resumed', 'recurring item', 'recurring items'),
  'recurring_template.cancel': counted('cancelled', 'recurring item', 'recurring items'),
  'recurring_template.complete': counted('completed', 'recurring item', 'recurring items'),
  'recurring_template.delete': counted('deleted', 'recurring item', 'recurring items'),
  'recurring_occurrence.confirm': counted('confirmed', 'recurring item', 'recurring items'),
  'recurring_occurrence.skip': counted('skipped', 'recurring item', 'recurring items'),
  mcp_token_create: counted('connected', 'app', 'apps', 'an'),
  mcp_token_revoke: counted('disconnected', 'app', 'apps', 'an'),
  token_denied: times('was blocked'),
  passkey_create: counted('added', 'passkey', 'passkeys'),
  passkey_delete: counted('deleted', 'passkey', 'passkeys'),
};

const FIELD_NAMES: Record<string, string> = {
  amount: 'amount',
  currency: 'currency',
  type: 'type',
  category_id: 'category',
  account_id: 'account',
  to_account_id: 'receiving account',
  to_amount: 'amount received',
  to_currency: 'currency received',
  card_statement_date: 'card bill',
  description: 'description',
  transaction_date: 'date',
  name: 'name',
  phone: 'phone',
  permissions: 'access',
  limits: 'limits',
};

export interface AuditRecord {
  action: string;
  entityType: string;
  oldValue: string | null;
  newValue: string | null;
}

type StoredValue = Record<string, unknown>;

function parseStoredValue(value: string | null): StoredValue | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as StoredValue)
      : null;
  } catch {
    return null;
  }
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function activityKind({ action, entityType, newValue }: AuditRecord): string {
  const isImport =
    action === 'create' &&
    entityType === 'transaction' &&
    parseStoredValue(newValue)?.action === CSV_IMPORT_KIND;
  return isImport ? CSV_IMPORT_KIND : `${action}:${entityType}`;
}

function wordingFor(kind: string): Wording {
  if (Object.hasOwn(SPECIFIC_WORDING, kind)) return SPECIFIC_WORDING[kind];
  const [action, entityType] = kind.split(':', 2);
  if (Object.hasOwn(ACTION_WORDING, action)) {
    return ACTION_WORDING[action as keyof typeof ACTION_WORDING];
  }
  if (Object.hasOwn(ENTITY_VERBS, action) && Object.hasOwn(ENTITY_NOUNS, entityType)) {
    const [one, many, article] = ENTITY_NOUNS[entityType];
    return counted(ENTITY_VERBS[action as EntityAction], one, many, article);
  }
  return times(`made another change (${action.replace(/[^a-z0-9]+/gi, ' ').trim()})`);
}

export function activitySentence(actor: string, kind: string, count: number): string {
  const [once, repeated] = wordingFor(kind);
  return `${actor} ${count === 1 ? once : repeated(count)}`;
}

export function activitySummary(kind: string): string {
  const [once] = wordingFor(kind);
  return `${once[0].toUpperCase()}${once.slice(1)}`;
}

function permissionLabel(id: unknown): string | null {
  return PERMISSIONS.find((permission) => permission.id === id)?.label ?? null;
}

function describeBlockedRequest(value: StoredValue | null): string {
  const missing = Array.isArray(value?.missing) ? value.missing : [];
  const label = [value?.subject, value?.permission, ...missing].map(permissionLabel).find(Boolean);
  if (label) return label;
  if (value?.subject === 'limit:category') return 'Use a category outside its limit';
  if (value?.subject === 'limit:own_transactions') return 'Change a transaction it did not add';
  if (value?.method === 'GET') return 'Read something apps cannot open';
  if (typeof value?.method === 'string') return 'Change something apps cannot change';
  return 'Use a tool apps cannot use';
}

function moneyOf(value: StoredValue): string | null {
  const { amount, currency } = value;
  if (typeof amount !== 'string' && typeof amount !== 'number') return null;
  if (typeof currency !== 'string' || !isValidCurrency(currency)) return null;
  return formatExactCurrency(String(amount), currency);
}

function describeChangedFields(before: StoredValue, after: StoredValue): string | null {
  const fields = Object.keys(after).filter(
    (field) =>
      Object.hasOwn(FIELD_NAMES, field) &&
      JSON.stringify(before[field]) !== JSON.stringify(after[field])
  );
  if (fields.length === 0) return null;
  const description = fields.includes('description') ? textOf(after.description) : null;
  const names = `Changed ${fields.map((field) => FIELD_NAMES[field]).join(', ')}`;
  return description ? `${description}: ${names.toLowerCase()}` : names;
}

function describeNamedUpdate(before: StoredValue, after: StoredValue): string | null {
  const [oldName, newName] = [textOf(before.name), textOf(after.name)];
  const name = oldName && newName && oldName !== newName ? `${oldName} is now ${newName}` : newName;
  const changes = describeChangedFields({ ...before, name: after.name }, after);
  return name && changes ? `${name}: ${changes.toLowerCase()}` : (name ?? changes);
}

export function activityDetail(record: AuditRecord): string | null {
  const before = parseStoredValue(record.oldValue);
  const after = parseStoredValue(record.newValue);
  if (record.action === BLOCKED_ACTION) return describeBlockedRequest(after);

  const value = after ?? before;
  if (!value) return null;
  if (activityKind(record) === CSV_IMPORT_KIND) {
    return `${Number(value.imported) || 0} added, ${Number(value.skipped) || 0} skipped`;
  }
  if (record.action === 'update' && ['passkey', 'app_password'].includes(record.entityType)) {
    return describeNamedUpdate(before ?? {}, value);
  }
  if (record.action === 'theme_change') return textOf(value.theme);
  if (record.action === 'recurring_occurrence.skip') return textOf(value.skip_reason);
  if (record.action === 'recurring_template.update') {
    return textOf(value.name) ?? textOf(before?.name);
  }
  if (record.entityType === 'app_password') return textOf(value.name);
  if (before && after) {
    return textOf(after.pendingEmail) ?? describeChangedFields(before, after);
  }
  const subject =
    textOf(value.description) ??
    textOf(value.name) ??
    textOf(value.email) ??
    textOf(value.pendingEmail);
  return [subject, moneyOf(value)].filter(Boolean).join(', ') || null;
}

export function formatNames(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names[0]} and ${names.length - 1} other apps`;
}

function formatDay(date: string, today: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    ...options,
  });
}

export function formatShortDay(date: string, today: string): string {
  return formatDay(date, today, {});
}

export function formatDayHeading(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === addDaysISO(today, -1)) return 'Yesterday';
  return formatDay(date, today, { weekday: 'short' });
}
