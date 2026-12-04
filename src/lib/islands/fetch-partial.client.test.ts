import { afterAll, afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;
const FALLBACK = 'Calculation failed.';
const GLOBAL_KEYS = ['window', 'document', 'DOMParser'];

function installWindow(): { win: Window; saved: Globals } {
  const saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
  const win = new Window({ url: 'http://localhost/' });
  (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
  Object.assign(globalThis as Globals, {
    window: win,
    document: win.document,
    DOMParser: win.DOMParser,
  });
  return { win, saved };
}

describe('readErrorMessage', () => {
  let saved: Globals;
  let win: Window;
  let readErrorMessage: typeof import('./fetch-partial.client').readErrorMessage;

  beforeAll(async () => {
    ({ win, saved } = installWindow());
    ({ readErrorMessage } = await import('./fetch-partial.client'));
  });

  afterAll(async () => {
    await win.happyDOM.abort();
    Object.assign(globalThis as Globals, saved);
  });

  it('reads the message from a JSON error such as a failed CSRF check', () => {
    const body = JSON.stringify({
      success: false,
      error: { message: 'CSRF token validation failed', code: 'CSRF_VALIDATION_FAILED' },
    });

    expect(readErrorMessage(body, 'application/json', FALLBACK)).toBe(
      'CSRF token validation failed'
    );
  });

  it('accepts a plain string error from route-guard JSON', () => {
    expect(
      readErrorMessage('{"error":"Super admin access required"}', 'application/json', FALLBACK)
    ).toBe('Super admin access required');
  });

  it('reads the text of the route HTML alert', () => {
    const html =
      '<div class="alert alert-danger" role="alert"><svg></svg><span>Years must be at most 50</span></div>';

    expect(readErrorMessage(html, 'text/html; charset=utf-8', FALLBACK)).toBe(
      'Years must be at most 50'
    );
  });

  it('falls back when the body is empty or malformed', () => {
    expect(readErrorMessage('', 'text/html', FALLBACK)).toBe(FALLBACK);
    expect(readErrorMessage('not json', 'application/json', FALLBACK)).toBe(FALLBACK);
  });
});

describe('fetchPartial', () => {
  let saved: Globals;
  let win: Window;
  let originalFetch: typeof fetch;
  let calls: Array<{ url: URL; init?: RequestInit }>;
  let respond: () => Response;
  let partials: typeof import('./fetch-partial.client');

  beforeAll(async () => {
    ({ win, saved } = installWindow());
    originalFetch = globalThis.fetch;
    globalThis.fetch = mock((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: new URL(String(input), 'http://localhost'), init });
      return Promise.resolve(respond());
    }) as unknown as typeof fetch;
    partials = await import('./fetch-partial.client');
  });

  afterEach(() => {
    calls = [];
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await win.happyDOM.abort();
    Object.assign(globalThis as Globals, saved);
  });

  it('asks for HTML with the given params and returns the body', async () => {
    calls = [];
    respond = () =>
      new Response('<tr><td>row</td></tr>', { headers: { 'Content-Type': 'text/html' } });

    const html = await partials.fetchPartial('/api/accounts/a1/history', {
      params: { limit: '10' },
    });

    expect(html).toBe('<tr><td>row</td></tr>');
    expect(calls).toHaveLength(1);
    expect(calls[0].url.pathname).toBe('/api/accounts/a1/history');
    expect(calls[0].url.searchParams.get('limit')).toBe('10');
    expect(calls[0].url.searchParams.get('_render')).toBe('html');
    expect(calls[0].init?.method).toBe('GET');
  });

  it('sends a JSON body on POST', async () => {
    calls = [];
    respond = () => new Response('<p>ok</p>');

    await partials.fetchPartial('/api/calculators/compound', {
      method: 'POST',
      json: { years: 5 },
    });

    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.body).toBe('{"years":5}');
    expect(new Headers(calls[0].init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('throws the server message and status on an error response', async () => {
    calls = [];
    respond = () =>
      new Response(JSON.stringify({ error: { message: 'Not found' } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });

    const error = await partials
      .fetchPartial('/api/user/sessions')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(partials.PartialRequestError);
    expect((error as InstanceType<typeof partials.PartialRequestError>).message).toBe('Not found');
    expect((error as InstanceType<typeof partials.PartialRequestError>).status).toBe(404);
  });
});
