import { describe, expect, it } from 'bun:test';
import { BackfillClient } from './client';

function stubFetch(handler: (url: string, init?: RequestInit) => Response): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)) as typeof fetch;
}

const signInOk = () =>
  new Response('{}', {
    status: 200,
    headers: { 'set-cookie': 'allowealth.session_token=abc; Path=/' },
  });

const csrfOk = (value = 't') =>
  new Response('', { status: 200, headers: { 'set-cookie': `csrf_token=${value}; Path=/` } });

const bootstrap = (url: string): Response | null => {
  if (url.endsWith('/api/auth/sign-in/email')) return signInOk();
  if (url.endsWith('/dashboard')) return csrfOk();
  return null;
};

describe('BackfillClient', () => {
  it('sends the CSRF token URL-decoded', async () => {
    let sent: string | undefined;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url, init) => {
        if (url.endsWith('/api/auth/sign-in/email')) return signInOk();
        if (url.endsWith('/dashboard')) return csrfOk('a%2Bb%3D');
        sent = new Headers(init?.headers).get('X-CSRF-Token') ?? undefined;
        return new Response('{"success":true,"data":{}}', { status: 200 });
      }),
    });
    await c.signIn();
    await c.post('/api/x', {});
    expect(sent).toBe('a+b=');
  });

  it('retries a 500 and then succeeds', async () => {
    let calls = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url) => {
        const boot = bootstrap(url);
        if (boot) return boot;
        calls++;
        return calls < 2
          ? new Response('err', { status: 500 })
          : new Response('{"success":true,"data":{"ok":1}}', { status: 200 });
      }),
    });
    await c.signIn();
    expect(await c.post('/api/x', {})).toEqual({ ok: 1 });
    expect(calls).toBe(2);
  });

  it('does not retry a 400 and surfaces the body', async () => {
    let calls = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url) => {
        const boot = bootstrap(url);
        if (boot) return boot;
        calls++;
        return new Response('{"error":{"message":"Validation failed"}}', { status: 400 });
      }),
    });
    await c.signIn();
    expect(c.post('/api/x', {})).rejects.toThrow(/Validation failed/);
    expect(calls).toBe(1);
  });

  it('re-signs in once on a 401 and retries', async () => {
    let signIns = 0;
    let calls = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url) => {
        if (url.endsWith('/api/auth/sign-in/email')) {
          signIns++;
          return signInOk();
        }
        if (url.endsWith('/dashboard')) return csrfOk();
        calls++;
        return calls < 2
          ? new Response('nope', { status: 401 })
          : new Response('{"success":true,"data":{"ok":1}}', { status: 200 });
      }),
    });
    await c.signIn();
    expect(await c.get('/api/x')).toEqual({ ok: 1 });
    expect(signIns).toBe(2);
  });

  it('pages past the 100-row cap', async () => {
    const page = (n: number) =>
      JSON.stringify({
        success: true,
        data: { transactions: Array.from({ length: n }, (_, i) => ({ i })) },
      });
    let call = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url) => {
        const boot = bootstrap(url);
        if (boot) return boot;
        call++;
        return new Response(page(call === 1 ? 100 : 20), { status: 200 });
      }),
    });
    await c.signIn();
    const rows = await c.getAll('/api/transactions?type=expense', 'transactions');
    expect(rows).toHaveLength(120);
  });

  it('appends paging params to a path that already has a query string', async () => {
    const seen: string[] = [];
    const c = new BackfillClient({
      baseUrl: 'http://x',
      email: 'e',
      password: 'p',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url) => {
        const boot = bootstrap(url);
        if (boot) return boot;
        seen.push(url);
        return new Response('{"success":true,"data":{"rows":[]}}', { status: 200 });
      }),
    });
    await c.signIn();
    await c.getAll('/api/transactions?type=expense', 'rows');
    expect(seen[0]).toBe('http://x/api/transactions?type=expense&limit=100&offset=0');
  });

  it('uses Bearer auth without sign-in or CSRF when given an app password token', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
    const c = new BackfillClient({
      baseUrl: 'http://x',
      token: 'aw_pat_testtoken',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url, init) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return new Response('{"success":true,"data":{"ok":1}}', { status: 200 });
      }),
    });

    await c.signIn();
    expect(calls).toHaveLength(0);

    expect(await c.post('/api/transactions', { amount: '10' })).toEqual({ ok: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.Authorization).toBe('Bearer aw_pat_testtoken');
    expect(calls[0].headers.cookie).toBeUndefined();
    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined();
  });

  it('forMember injects created_by_user_id on POST /api/transactions only', async () => {
    const bodies: Array<{ url: string; body: unknown }> = [];
    const c = new BackfillClient({
      baseUrl: 'http://x',
      token: 'aw_pat_testtoken',
      retryDelayMs: 0,
      fetchImpl: stubFetch((url, init) => {
        bodies.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return new Response('{"success":true,"data":{"ok":1}}', { status: 200 });
      }),
    });

    const attributed = c.forMember('usr-b');
    await attributed.post('/api/transactions', { amount: '10' });
    await attributed.post('/api/budgets', { budget_amount: '100' });

    expect(bodies).toEqual([
      { url: 'http://x/api/transactions', body: { amount: '10', created_by_user_id: 'usr-b' } },
      { url: 'http://x/api/budgets', body: { budget_amount: '100' } },
    ]);
  });

  it('retries 429 responses respecting Retry-After without counting against 5xx retries', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      token: 'aw_pat_testtoken',
      retryDelayMs: 10,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: stubFetch(() => {
        calls++;
        if (calls <= 2) {
          return new Response('{"success":false,"error":{"message":"Slow down"}}', {
            status: 429,
            headers: { 'Retry-After': '3' },
          });
        }
        return new Response('{"success":true,"data":{"ok":1}}', { status: 200 });
      }),
    });

    expect(await c.get('/api/accounts')).toEqual({ ok: 1 });
    expect(calls).toBe(3);
    expect(sleeps).toEqual([3000, 3000]);
  });

  it('does not attempt cookie sign-in on 403 when using a Bearer token', async () => {
    let calls = 0;
    const c = new BackfillClient({
      baseUrl: 'http://x',
      token: 'aw_pat_testtoken',
      retryDelayMs: 0,
      fetchImpl: stubFetch(() => {
        calls++;
        return new Response(
          '{"success":false,"error":{"message":"Missing permission","code":"APP_PASSWORD_PERMISSION_MISSING"}}',
          { status: 403 }
        );
      }),
    });

    await expect(c.post('/api/accounts', {})).rejects.toThrow(/Missing permission/);
    expect(calls).toBe(1);
  });
});
