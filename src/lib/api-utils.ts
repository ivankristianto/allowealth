import { hasWorkspace } from '@/lib/auth/workspace-user';
import type { APIContext } from 'astro';
import type { BaseIssue, BaseSchema, BaseSchemaAsync } from 'valibot';
import { safeParse, safeParseAsync } from 'valibot';
import { logError } from '@/lib/logger';
import { noteRefusal } from '@/lib/events';
import { PAGINATION } from '@/lib/constants/pagination';
import { requireTenantContext } from '@/lib/tenant/context';
import { ServiceError, ServiceErrorCode } from '@/services/service-errors';
import type { RetryIdentity } from '@/services/retry-safe-save';
import { idempotencyKeySchema } from '@/lib/validation/transactions';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    message: string;
    code?: string;
    details?: unknown;
  };
}

export interface ValidationResultSuccess<T> {
  success: true;
  data: T;
}

/**
 * Result of validateBody - error case
 */
export interface ApiValidationIssue {
  path: string[];
  message: string;
  code: string;
}

export interface ValidationError {
  success: false;
  error: {
    issues: ApiValidationIssue[];
  };
}

export type ValidationResult<T> = ValidationResultSuccess<T> | ValidationError;

/**
 * Type guard to check if validation failed
 * Use this to access error.issues without type assertions
 *
 * @example
 * ```typescript
 * const validation = await validateBody(request, schema);
 * if (isValidationError(validation)) {
 *   // TypeScript knows validation.error.issues exists here
 *   return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
 * }
 * ```
 */
export function isValidationError<T>(result: ValidationResult<T>): result is ValidationError {
  return result.success === false;
}

export function successResponse<T>(data: T, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
    } as ApiResponse<T>),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
      },
    }
  );
}

export function retryIdentityOf(request: Request, userId: string): RetryIdentity | undefined {
  const header = request.headers.get('idempotency-key');
  if (header === null) return undefined;
  const key = safeParse(idempotencyKeySchema, header);
  if (!key.success) {
    throw new ServiceError(ServiceErrorCode.INVALID_IDEMPOTENCY_KEY, key.issues[0].message, 400);
  }
  return { key: key.output, userId };
}

export function errorResponse(
  message: string,
  status = 400,
  code?: string,
  details?: unknown
): Response {
  noteRefusal(code ?? `HTTP_${status}`, details);
  return new Response(
    JSON.stringify({
      success: false,
      error: {
        message,
        code,
        details,
      },
    } as ApiResponse),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
      },
    }
  );
}

/**
 * Validate request body with a schema
 *
 * @param request - The HTTP request object
 * @param schema - Validation schema to validate against
 * @returns ValidationResult with either parsed data (success) or normalized issues (failure)
 *
 * @example
 * ```typescript
 * const validation = await validateBody(context.request, mySchema);
 * if (isValidationError(validation)) {
 *   return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
 * }
 * // validation.data is available here
 * ```
 */
export async function validateBody<T>(
  request: Request,
  schema:
    BaseSchema<unknown, T, BaseIssue<unknown>> | BaseSchemaAsync<unknown, T, BaseIssue<unknown>>
): Promise<ValidationResult<T>> {
  try {
    const body = await request.json();

    const result = await safeParseAsync(schema, body);

    if (result.success) {
      return { success: true, data: result.output };
    }

    return {
      success: false,
      error: {
        issues: result.issues.map(normalizeApiValidationIssue),
      },
    };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        success: false,
        error: {
          issues: [
            {
              code: 'custom' as const,
              message: 'Invalid JSON in request body',
              path: [],
            },
          ],
        },
      };
    }
    return {
      success: false,
      error: {
        issues: [
          {
            code: 'custom' as const,
            message: 'Failed to parse request body',
            path: [],
          },
        ],
      },
    };
  }
}

/** Validate the query string against a schema; only parameters that are present are passed in. */
export function validateQuery<T>(
  url: URL,
  schema: BaseSchema<unknown, T, BaseIssue<unknown>>
): ValidationResult<T> {
  const result = safeParse(schema, getQueryParams(url));
  if (result.success) {
    return { success: true, data: result.output };
  }
  return { success: false, error: { issues: result.issues.map(normalizeApiValidationIssue) } };
}

/** The usual catch block: 401 for no user, ServiceError as is, anything else logged with an id. */
export function routeErrorResponse(error: unknown, action: string): Response {
  if (error instanceof Error && error.message === 'Unauthorized') {
    return errorResponse('Unauthorized', 401);
  }
  if (error instanceof ServiceError) {
    // A service that validated a merged record names the fields, as body validation does
    const issues = error.details?.issues;
    return errorResponse(
      error.message,
      error.statusCode,
      error.code,
      Array.isArray(issues) ? issues : undefined
    );
  }
  const errorId = logError(`Failed to ${action}`, error);
  return errorResponse(`Failed to ${action}`, 500, 'INTERNAL_ERROR', { errorId });
}

function normalizeApiValidationIssue(issue: BaseIssue<unknown>): ApiValidationIssue {
  return {
    path: issue.path?.flatMap((item) => (item.key === null ? [] : [String(item.key)])) ?? [],
    message: issue.message,
    code: issue.type,
  };
}

/**
 * Authenticated user context returned by getAuthenticatedUser
 */
export interface AuthenticatedUser {
  userId: string;
  workspaceId: string | null;
  role: 'admin' | 'member' | 'super_admin';
}

/**
 * Get authenticated user from middleware-validated session
 *
 * Uses the user data already validated and set by middleware in `context.locals.user`.
 * This avoids redundant database calls since the middleware has already validated
 * the session.
 *
 * @param context - Astro API context with locals set by middleware
 * @returns AuthenticatedUser object with userId, workspaceId, and role
 * @throws Error with message 'Unauthorized' if not authenticated
 *
 * @example
 * ```typescript
 * export const GET: APIRoute = async (context) => {
 *   try {
 *     const auth = getAuthenticatedUser(context);
 *     // auth.userId, auth.workspaceId, auth.role are now available
 *     await service.findAll(auth.workspaceId);
 *   } catch (error) {
 *     if (error instanceof Error && error.message === 'Unauthorized') {
 *       return errorResponse('Unauthorized', 401);
 *     }
 *     throw error;
 *   }
 * }
 * ```
 */
export function getAuthenticatedUser(context: APIContext): AuthenticatedUser {
  const user = context.locals.user;
  if (!user?.id) throw new Error('Unauthorized');

  if (user.role === 'super_admin') {
    return { userId: user.id, workspaceId: null, role: 'super_admin' };
  }

  if (!user.workspaceId) throw new Error('Unauthorized');

  return requireTenantContext({
    userId: user.id,
    workspaceId: user.workspaceId,
    role: user.role,
  });
}

export interface WorkspaceUser {
  userId: string;
  workspaceId: string;
  role: 'admin' | 'member';
}

/**
 * getAuthenticatedUser for workspace-scoped routes. Super admins have no
 * workspace, so they get Error('Unauthorized') instead of a null workspaceId.
 */
export function getWorkspaceUser(context: APIContext): WorkspaceUser {
  const auth = getAuthenticatedUser(context);
  if (!hasWorkspace(auth)) throw new Error('Unauthorized');

  return { userId: auth.userId, workspaceId: auth.workspaceId, role: auth.role };
}

/**
 * Require authentication for API routes
 *
 * @deprecated Use `getAuthenticatedUser(context)` instead. This function makes
 * a redundant database call since the middleware already validates the session
 * and sets `context.locals.user`.
 *
 * Validates the session and returns the user ID. Throws an error
 * if the user is not authenticated. This error should be caught
 * by the route handler and returned as a 401 response.
 *
 * @param context - Astro API context containing request cookies
 * @returns User ID string (never null for authenticated requests)
 * @throws Error with message 'Unauthorized' if not authenticated
 */
export async function requireAuth(context: APIContext): Promise<string> {
  // Use getAuthenticatedUser to avoid redundant database call
  const auth = getAuthenticatedUser(context);
  return auth.userId;
}

export function getQueryParams(url: URL): Record<string, string> {
  const params: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    params[key] = value;
  });
  return params;
}

/** Parse an integer query param, falling back when it is missing or not a number. */
export function parseIntParam(value: string | null, fallback: number): number {
  const parsed = parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Parse pagination params
 * Normal requests are capped at 100 items.
 * Internal requests (with _internal=true) are capped at 10000 for caching purposes.
 */
export function getPaginationParams(url: URL): { limit: number; offset: number } {
  const limit = parseIntParam(url.searchParams.get('limit'), PAGINATION.DEFAULT_PAGE_SIZE);
  const offset = parseIntParam(url.searchParams.get('offset'), 0);
  const isInternal = url.searchParams.get('_internal') === 'true';

  // Internal requests (for caching) allow higher limits
  const maxLimit = isInternal ? 10000 : 100;

  return {
    limit: Math.min(Math.max(limit, 1), maxLimit),
    offset: Math.max(offset, 0),
  };
}

export function isValidDate(date: Date): boolean {
  return date instanceof Date && !isNaN(date.getTime());
}
