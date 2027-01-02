/**
 * One server-rendered fragment from a route that answers `_render=html`, for widgets that
 * swap a single element rather than a group of page regions.
 */

import { csrfFetch } from '@/lib/csrf-client';
import { sanitizeHtmlFragment } from '@/lib/dom/sanitize-fragment';

export interface FetchPartialOptions {
  params?: Record<string, string>;
  method?: 'GET' | 'POST';
  /** Sent as a JSON body. */
  json?: unknown;
  signal?: AbortSignal;
  redirect?: RequestRedirect;
}

export class PartialRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'PartialRequestError';
  }
}

/** Middleware (CSRF, auth, rate limits) answers in JSON before a route's HTML alert can. */
export function readErrorMessage(
  body: string,
  contentType: string | null,
  fallback: string
): string {
  if (contentType?.includes('application/json')) {
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } | string };
      const message = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message;
      return message || fallback;
    } catch {
      return fallback;
    }
  }
  return sanitizeHtmlFragment(body).textContent?.trim() || fallback;
}

/** Throws PartialRequestError with the server's message when the response is not ok. */
export async function fetchPartial(
  endpoint: string,
  options: FetchPartialOptions = {}
): Promise<string> {
  const url = new URL(endpoint, window.location.origin);
  for (const [key, value] of Object.entries(options.params ?? {})) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('_render', 'html');

  const headers: Record<string, string> = { Accept: 'text/html' };
  if (options.json !== undefined) headers['Content-Type'] = 'application/json';

  const response = await csrfFetch(`${url.pathname}${url.search}`, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.json === undefined ? undefined : JSON.stringify(options.json),
    signal: options.signal,
    redirect: options.redirect,
  });
  const body = await response.text();
  if (!response.ok) {
    const fallback = `Request failed (${response.status})`;
    throw new PartialRequestError(
      readErrorMessage(body, response.headers.get('Content-Type'), fallback),
      response.status
    );
  }
  return body;
}
