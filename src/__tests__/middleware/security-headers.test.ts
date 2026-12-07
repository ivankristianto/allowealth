import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { APIContext } from 'astro';
import { securityHeaders } from '@/middleware/security-headers';

function createMockContext(): APIContext {
  return {
    locals: {},
    request: new Request('http://localhost/test'),
    url: new URL('http://localhost/test'),
    params: {},
    cookies: {
      get: () => undefined,
      set: () => {},
      delete: () => {},
      has: () => false,
      headers: () => new Headers(),
    },
    redirect: () => new Response(null, { status: 302 }),
    rewrite: () => new Request('http://localhost/test'),
    clientAddress: '127.0.0.1',
    site: new URL('http://localhost'),
    generator: 'Astro',
    props: {},
    routePattern: '/',
    isPrerendered: false,
    currentLocale: undefined,
    preferredLocale: undefined,
    preferredLocaleList: undefined,
    getActionResult: () => undefined,
    callAction: async () => ({ data: undefined, error: undefined }),
    originPathname: '/',
  } as unknown as APIContext;
}

async function productionCspDirectives(): Promise<Map<string, string>> {
  const response = await securityHeaders(
    createMockContext(),
    async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
  );
  if (!(response instanceof Response)) throw new Error('expected a Response');
  const header = response.headers.get('Content-Security-Policy') ?? '';
  return new Map(
    header.split(';').map((directive) => {
      const [name = '', ...sources] = directive.trim().split(/\s+/);
      return [name, sources.join(' ')];
    })
  );
}

// bun test runs without import.meta.env.DEV, so these read the production policy
describe('CSP directives for Turnstile', () => {
  test('allows the Turnstile script, iframe and API, and nothing else off-site for scripts', async () => {
    const csp = await productionCspDirectives();

    expect(csp.get('script-src')).toStartWith("'self' https://challenges.cloudflare.com 'nonce-");
    expect(csp.get('frame-src')).toBe('https://challenges.cloudflare.com');
    expect(csp.get('connect-src')).toBe("'self' https://challenges.cloudflare.com");
  });

  test('production CSP does not allow unsafe-eval or unsafe-inline scripts', async () => {
    const csp = await productionCspDirectives();

    expect(csp.get('script-src')).not.toContain('unsafe-eval');
    expect(csp.get('script-src')).not.toContain('unsafe-inline');
  });

  test('HTML responses do not buffer through response.text()', async () => {
    const context = createMockContext();
    const originalResponse = new Response(
      '<!doctype html><html><head></head><body><script nonce="existing">console.log("ok")</script></body></html>',
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
        },
      }
    );
    let textCalled = false;
    (originalResponse as Response & { text: () => Promise<string> }).text = async () => {
      textCalled = true;
      throw new Error('response.text() should not be called for HTML responses');
    };

    const response = await securityHeaders(context as any, async () => originalResponse);
    expect(response).toBeInstanceOf(Response);
    if (!(response instanceof Response)) {
      throw new Error('securityHeaders middleware must return a Response');
    }

    expect(response.headers.get('Content-Security-Policy')).toContain(
      `'nonce-${context.locals.cspNonce}'`
    );
    expect(textCalled).toBe(false);
    expect(await response.text()).toContain('<script nonce="existing">');
  });

  test('explicit inline scripts read the nonce from Astro locals', () => {
    const signupPage = readFileSync('src/pages/signup.astro', 'utf-8');
    const turnstile = readFileSync('src/components/atoms/Turnstile.astro', 'utf-8');

    expect(signupPage).toContain("const cspNonce = Astro.locals.cspNonce || ''");
    expect(signupPage).toContain('nonce={cspNonce}');
    expect(turnstile).toContain("const cspNonce = Astro.locals.cspNonce || ''");
    expect(turnstile).toContain('nonce={cspNonce}');
  });
});
