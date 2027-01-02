import { redactSecrets } from '@/lib/logger';
import type { AttributeValue } from './otlp';

export const EFFECTS = [
  'transaction_created',
  'transaction_updated',
  'transaction_deleted',
  'source_balance_moved',
  'destination_balance_moved',
  'source_already_counted',
  'destination_already_counted',
  'balance_updated',
  'retry_reused',
  'rows_changed',
  'rows_failed',
] as const;

export type Effects = Partial<Record<(typeof EFFECTS)[number], boolean | number>>;

const REPORTED_INPUT_FIELDS = new Set([
  'account_id',
  'account_name',
  'action',
  'amount',
  'balance',
  'base_currency',
  'cardStatementDate',
  'category_id',
  'category_name',
  'created_by_user_id',
  'currency',
  'date',
  'description',
  'end_date',
  'end_month',
  'fromAccountId',
  'ids',
  'limit',
  'month',
  'notes',
  'payload',
  'quote_currency',
  'recorded_at',
  'start_date',
  'start_month',
  'toAccountId',
  'toAmount',
  'to_account_id',
  'transactionDate',
  'transaction_date',
  'type',
  'year',
]);

const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const CONTACT_PATTERNS = [
  /\S+@\S+/g,
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/g,
  /(?:[0-9a-f]{0,4}:){2,}[0-9a-f]{0,4}/gi,
  /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi,
  /\S+\?\S+/g,
  /[\w.+/=-]{20,}/g,
];
const LONGEST_TOKEN_NAME = 40;
const MOST_ENTITY_IDS = 20;

type Rule = (value: unknown) => AttributeValue | undefined;

const oneOf =
  (...allowed: string[]): Rule =>
  (value) =>
    typeof value === 'string' && allowed.includes(value) ? value : undefined;

const matching =
  (pattern: RegExp): Rule =>
  (value) =>
    typeof value === 'string' && pattern.test(value) ? redactSecrets(value) : undefined;

const id = matching(/^[\w-]{1,64}$/);
const code = matching(/^[A-Z][A-Z0-9_]{1,63}$/);
const errorType = matching(/^[A-Za-z]{0,60}(?:Error|Exception)$/);
const count: Rule = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined;

const list =
  (rule: (value: unknown) => string | undefined, most: number): Rule =>
  (value) => {
    if (!Array.isArray(value)) return undefined;
    const kept = value.slice(0, most).flatMap((item) => rule(item) ?? []);
    return kept.length > 0 ? kept : undefined;
  };

const tokenName: Rule = (value) => {
  if (typeof value !== 'string') return undefined;
  const redacted = CONTACT_PATTERNS.reduce(
    (text, pattern) => text.replace(pattern, '[REDACTED]'),
    redactSecrets(value)
  );
  return redacted.slice(0, LONGEST_TOKEN_NAME);
};

const RULES = {
  actor: [
    'allowealth.actor.type',
    oneOf('session', 'app_password', 'oauth', 'system', 'anonymous'),
  ],
  tokenId: ['allowealth.actor.token_id', id],
  tokenName: ['allowealth.actor.token_name', tokenName],
  requestId: ['allowealth.request_id', matching(/^[0-9a-f]{32}$/)],
  workspaceId: ['allowealth.workspace_id', id],
  userId: ['allowealth.user_id', id],
  method: [
    'http.request.method',
    (value) => (HTTP_METHODS.includes(value as string) ? (value as string) : '_OTHER'),
  ],
  route: ['http.route', matching(/^\/[\w\-./[\]]{0,200}$/)],
  status: ['http.response.status_code', count],
  durationMs: ['allowealth.duration_ms', count],
  responseKind: ['allowealth.response_kind', oneOf('page', 'api', 'partial')],
  tool: ['allowealth.mcp.tool', matching(/^[a-z_]{1,40}$/)],
  operation: ['allowealth.operation', matching(/^[a-z_]{1,40}\.[a-z_]{1,40}$/)],
  entityType: ['allowealth.entity.type', oneOf('transaction', 'transfer', 'account')],
  entityIds: [
    'allowealth.entity.ids',
    list((value) => id(value) as string | undefined, MOST_ENTITY_IDS),
  ],
  reasonCode: ['allowealth.reason_code', code],
  invalidFields: [
    'allowealth.invalid_fields',
    list(
      (value) => (REPORTED_INPUT_FIELDS.has(value as string) ? (value as string) : undefined),
      REPORTED_INPUT_FIELDS.size
    ),
  ],
  errorId: ['allowealth.error.id', matching(/^[0-9a-f]{8}$/)],
  errorType: ['error.type', errorType],
  errorCode: ['allowealth.error.code', code],
  causeType: ['allowealth.error.cause_type', errorType],
  stack: ['exception.stacktrace', (value) => (typeof value === 'string' ? value : undefined)],
  logTag: ['allowealth.log.tag', matching(/^[\w:.-]{1,40}$/)],
  codeLocation: ['allowealth.log.location', matching(/^[\w./@-]{1,200}:\d+$/)],
  phase: ['allowealth.lifecycle.phase', oneOf('start', 'stop', 'migration')],
  outcome: ['allowealth.outcome', oneOf('success', 'failure', 'up_to_date', 'time_limit')],
} satisfies Record<string, [string, Rule]>;

export type FieldName = keyof typeof RULES;

const REQUEST_FIELDS = [
  'requestId',
  'workspaceId',
  'userId',
  'actor',
  'tokenId',
  'tokenName',
  'method',
  'route',
  'tool',
] as const;
const ERROR_FIELDS = ['errorType', 'errorCode', 'causeType', 'stack'] as const;

const EVENTS = {
  'http.request': [...REQUEST_FIELDS, 'status', 'durationMs', 'responseKind'],
  'operation.completed': [...REQUEST_FIELDS, 'operation', 'entityType', 'entityIds'],
  'operation.refused': [...REQUEST_FIELDS, 'operation', 'status', 'reasonCode', 'invalidFields'],
  'operation.failed': [...REQUEST_FIELDS, 'operation', 'errorId', ...ERROR_FIELDS],
  'app.log': [...REQUEST_FIELDS, 'logTag', 'codeLocation', ...ERROR_FIELDS],
  'app.lifecycle': ['actor', 'phase', 'outcome', 'durationMs', ...ERROR_FIELDS],
} as const satisfies Record<string, readonly FieldName[]>;

export type EventName = keyof typeof EVENTS;
export type EventFields<Name extends EventName> = Partial<
  Record<(typeof EVENTS)[Name][number], unknown>
> &
  (Name extends 'operation.completed' ? { effects?: Effects } : unknown);

export function allowedAttributes<Name extends EventName>(
  name: Name,
  fields: EventFields<Name>
): Record<string, AttributeValue> {
  const given = fields as Partial<Record<FieldName, unknown>> & { effects?: Effects };
  const attributes: Record<string, AttributeValue> = {};
  for (const field of EVENTS[name]) {
    if (given[field] === undefined || given[field] === null) continue;
    const [key, rule] = RULES[field] as [string, Rule];
    const value = rule(given[field]);
    if (value !== undefined) attributes[key] = value;
  }
  if (name === 'operation.completed' && given.effects) {
    for (const effect of EFFECTS) {
      const value = given.effects[effect];
      if (typeof value === 'boolean' || typeof value === 'number') {
        attributes[`allowealth.effect.${effect}`] = value;
      }
    }
  }
  return attributes;
}
