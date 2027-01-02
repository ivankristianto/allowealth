import { AsyncLocalStorage } from 'node:async_hooks';
import type { APIContext } from 'astro';
import { describeRequests, logError } from '@/lib/logger';
import type { TokenActor } from '@/lib/token-actor';
import type { Effects } from './fields';
import { operationOf, OTHER_TOOL_OPERATION, toolOperationOf } from './operations';
import { describeRequestsWith, emitEvent, emitFailure, eventsAreOn } from './stream';

export const REQUEST_ID_HEADER = 'X-Request-Id';

const TRACEPARENT = /^00-(?!0{32})([0-9a-f]{32})-(?!0{16})[0-9a-f]{16}-[0-9a-f]{2}$/;
const TOKEN_REFUSAL_STATUSES = new Set([401, 403, 423, 429]);
const APP_PASSWORD_OPERATION = 'app_password.request';
const TOOL_REFUSED = 'TOOL_REFUSED';
const INVALID_APP_PASSWORD = 'APP_PASSWORD_INVALID';

export interface OperationOutcome {
  entityType: 'transaction' | 'transfer' | 'account';
  entityIds: string[];
  effects: Effects;
}

interface RequestScope {
  requestId: string;
  method: string;
  route: string;
  locals: App.Locals;
  operation?: string;
  tool?: string;
  token?: Pick<TokenActor, 'kind' | 'tokenId' | 'tokenName' | 'userId' | 'workspaceId'>;
  outcome?: OperationOutcome;
  refusal?: { code: string; fields?: string[] };
  failed?: boolean;
}

const scopes = new AsyncLocalStorage<RequestScope>();
const answered = new WeakMap<Request, string>();

function newRequestId(request: Request): string {
  const callerTrace = TRACEPARENT.exec(request.headers.get('traceparent') ?? '')?.[1];
  return callerTrace ?? crypto.randomUUID().replaceAll('-', '');
}

function fieldsOf(scope: RequestScope) {
  const { requestId, method, route, tool, locals, token } = scope;
  const user = locals.user;
  return {
    requestId,
    method,
    route,
    tool,
    workspaceId: token?.workspaceId ?? user?.workspaceId,
    userId: token?.userId ?? user?.id,
    actor: token?.kind ?? (user ? 'session' : 'anonymous'),
    tokenId: token?.tokenId,
    tokenName: token?.tokenName,
  };
}

describeRequests(() => scopes.getStore()?.requestId);
describeRequestsWith(
  () => {
    const scope = scopes.getStore();
    return scope ? fieldsOf(scope) : { actor: 'system' };
  },
  () => {
    const scope = scopes.getStore();
    if (scope) scope.failed = true;
    return scope?.operation;
  }
);

export function noteTokenActor(token: NonNullable<RequestScope['token']>): void {
  const scope = scopes.getStore();
  if (scope) scope.token = token;
}

export function noteRefusal(code: string, issues?: unknown): void {
  const scope = scopes.getStore();
  if (!scope || !eventsAreOn()) return;
  const fields = Array.isArray(issues)
    ? [...new Set(issues.flatMap((issue: { path?: string[] } | null) => issue?.path ?? []))]
    : undefined;
  scope.refusal = { code, fields };
}

export function recordOutcome(describe: () => OperationOutcome): void {
  const scope = scopes.getStore();
  if (!scope?.operation || !eventsAreOn()) return;
  try {
    scope.outcome = describe();
  } catch (error) {
    emitFailure(error);
  }
}

function responseKind(pathname: string, response: Response): 'page' | 'partial' | 'api' {
  if (!pathname.startsWith('/api/')) return 'page';
  return response.headers.get('content-type')?.startsWith('text/html') ? 'partial' : 'api';
}

function emitCompletion(scope: RequestScope, operation: string): void {
  emitEvent('operation.completed', { ...fieldsOf(scope), operation, ...scope.outcome });
}

function emitRefusal(
  scope: RequestScope,
  operation: string,
  reasonCode: string,
  status?: number
): void {
  emitEvent(
    'operation.refused',
    {
      ...fieldsOf(scope),
      operation,
      status,
      reasonCode,
      invalidFields: scope.refusal?.fields,
    },
    'warn'
  );
}

function emitOperation(scope: RequestScope, status: number): void {
  const { operation, refusal } = scope;
  if (status < 400) {
    if (operation) emitCompletion(scope, operation);
    return;
  }
  if (status >= 500) {
    if (operation && !scope.failed) emitFailure(undefined);
    return;
  }
  const tokenRefused =
    refusal?.code === INVALID_APP_PASSWORD ||
    (scope.token !== undefined && TOKEN_REFUSAL_STATUSES.has(status));
  if (!operation && !tokenRefused) return;
  emitRefusal(
    scope,
    operation ?? APP_PASSWORD_OPERATION,
    refusal?.code ?? `HTTP_${status}`,
    status
  );
}

export async function runInToolScope<Result extends { isError?: boolean }>(
  tool: string,
  run: () => Promise<Result>
): Promise<Result> {
  const request = scopes.getStore();
  if (!request || !eventsAreOn()) return run();
  const operation = toolOperationOf(tool);
  const scope: RequestScope = {
    ...request,
    tool,
    operation,
    outcome: undefined,
    refusal: undefined,
    failed: false,
  };
  return scopes.run(scope, async () => {
    let result: Result;
    try {
      result = await run();
    } catch (error) {
      Object.assign(request, { tool, operation });
      throw error;
    }
    if (!result.isError) {
      if (operation !== OTHER_TOOL_OPERATION) emitCompletion(scope, operation);
    } else if (!scope.failed) {
      emitRefusal(scope, operation, scope.refusal?.code ?? TOOL_REFUSED);
    }
    return result;
  });
}

export function recordRefusal(operation: string, reasonCode: string): void {
  const scope = scopes.getStore();
  if (scope && eventsAreOn()) emitRefusal(scope, operation, reasonCode);
}

function withRequestId(response: Response, requestId: string): Response {
  try {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set(REQUEST_ID_HEADER, requestId);
    return copy;
  }
}

async function answer(next: () => Promise<Response>): Promise<Response> {
  try {
    return await next();
  } catch (error) {
    logError('Unhandled request error', error);
    if (import.meta.env.DEV) throw error;
    return new Response(null, { status: 500 });
  }
}

export async function runInRequestScope(
  context: APIContext,
  next: () => Promise<Response>
): Promise<Response> {
  const { request, locals } = context;
  const { pathname } = context.url;
  const earlierId = answered.get(request);
  const scope: RequestScope = {
    requestId: earlierId ?? newRequestId(request),
    method: request.method,
    route: context.routePattern,
    locals,
  };
  answered.set(request, scope.requestId);
  if (!eventsAreOn() || earlierId) {
    return withRequestId(await scopes.run(scope, () => answer(next)), scope.requestId);
  }

  scope.operation = operationOf(scope.method, scope.route);
  const startedAt = performance.now();
  return scopes.run(scope, async () => {
    const response = await answer(next);
    emitEvent('http.request', {
      ...fieldsOf(scope),
      status: response.status,
      durationMs: performance.now() - startedAt,
      responseKind: responseKind(pathname, response),
    });
    emitOperation(scope, response.status);
    return withRequestId(response, scope.requestId);
  });
}
