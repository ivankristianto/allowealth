/** JSON requests for the FIRE settings pages: CSRF, the `{ success, data }` envelope, readable errors. */
import { csrfFetch } from '@/lib/csrf-client';

interface ErrorBody {
  error?: { message?: string; code?: string; details?: unknown };
}

export class SettingsRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /** Validation messages by field name, when the server tied them to fields. */
    readonly fields: Record<string, string> = {}
  ) {
    super(message);
    this.name = 'SettingsRequestError';
  }
}

function firstIssue(details: unknown): string | null {
  if (!Array.isArray(details)) return null;
  const issue = details.find(
    (item): item is { message: string } => typeof item?.message === 'string'
  );
  return issue?.message ?? null;
}

/** Server validation issues as messages by field: the last path segment names the field. */
export function fieldMessages(details: unknown): Record<string, string> {
  if (!Array.isArray(details)) return {};
  const fields: Record<string, string> = {};
  for (const issue of details) {
    const name = Array.isArray(issue?.path) ? issue.path.at(-1) : undefined;
    if (typeof name === 'string' && typeof issue.message === 'string' && !(name in fields)) {
      fields[name] = issue.message;
    }
  }
  return fields;
}

/** What to show for a failed request. A 403 names the cause, because the server's text may not. */
export function describeFailure(status: number, body: ErrorBody | null): string {
  if (status === 403) return 'Your account is not allowed to change this.';
  if (status === 401) return 'Your session has ended. Sign in again to continue.';
  const issue = firstIssue(body?.error?.details);
  if (issue) return issue;
  return body?.error?.message ?? 'The change could not be saved. Try again.';
}

/** What to show when a read fails. Never the server's own text. */
export function describeReadFailure(status: number): string {
  if (status === 0) return 'The server could not be reached. Check your connection.';
  if (status === 401) return 'Your session has ended. Sign in again to continue.';
  if (status === 403) return 'Your account is not allowed to see this.';
  if (status === 400) return 'These settings could not be used. Change one and try again.';
  return 'The server had a problem. Try again in a moment.';
}

export async function sendJson<T>(
  url: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown
): Promise<T> {
  let response: Response;
  try {
    response = await csrfFetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new SettingsRequestError('The server could not be reached. Check your connection.', 0);
  }

  const parsed = (await response.json().catch(() => null)) as
    ({ success?: boolean; data?: T } & ErrorBody) | null;
  if (!response.ok || !parsed?.success) {
    throw new SettingsRequestError(
      describeFailure(response.status, parsed),
      response.status,
      parsed?.error?.code,
      fieldMessages(parsed?.error?.details)
    );
  }
  return parsed.data as T;
}

/** GET with the same envelope and readable errors as `sendJson`. */
export async function readJson<T>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new SettingsRequestError(describeReadFailure(0), 0);
  }
  const parsed = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
  } | null;
  if (!response.ok || !parsed?.success) {
    throw new SettingsRequestError(describeReadFailure(response.status), response.status);
  }
  return parsed.data as T;
}

/** Soft-reloads the page so the server renders the saved state. Toasts survive the swap. */
export async function reloadCurrentPage(): Promise<void> {
  const { navigate } = await import('astro:transitions/client');
  await navigate(`${window.location.pathname}${window.location.search}`, { history: 'replace' });
}
