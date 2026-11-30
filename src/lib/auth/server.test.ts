import { afterEach, describe, expect, it, mock } from 'bun:test';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realSecurityActivityService from '@/services/security-activity.service';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';

let resetAuthInstance: (() => void) | null = null;
const logEventMock = mock(() => Promise.resolve());

mockModuleForFile('@/services/security-activity.service', realSecurityActivityService, () => ({
  securityActivityService: {
    logEvent: logEventMock,
  },
}));

afterEach(() => {
  setTestEnv(null);
  resetCacheManager();
  logEventMock.mockClear();
  // Reset the lazy auth instance to ensure clean state between tests
  if (resetAuthInstance) {
    resetAuthInstance();
    resetAuthInstance = null;
  }
});

async function importFreshServer() {
  const mod = await import(`./server?test=${Date.now()}-${Math.random()}`);
  resetAuthInstance = mod.resetAuthInstance;
  return mod;
}

describe('better-auth server config', () => {
  it('creates an auth instance with google and two-factor enabled', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    });

    const mod = await importFreshServer();
    expect(mod.auth).toBeDefined();
  });

  it('logs sign-out through the session delete hook and leaves login to the sign-in plugin', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    });

    const mod = await importFreshServer();
    const sessionHooks = mod.auth.options.databaseHooks?.session;
    const pluginIds = mod.auth.options.plugins.map((plugin: { id: string }) => plugin.id);

    // A provisional session is inserted before the two-factor challenge, so inserts log nothing.
    expect(sessionHooks?.create?.after).toBeUndefined();
    expect(pluginIds.indexOf('log-completed-sign-in')).toBeGreaterThan(
      pluginIds.indexOf('two-factor')
    );

    await sessionHooks?.delete?.after?.({ userId: 'user-1' }, { path: '/sign-out' } as any);
    await sessionHooks?.delete?.after?.({ userId: 'user-1' }, { path: '/revoke-session' } as any);

    expect(logEventMock).toHaveBeenCalledWith({ type: 'logout', userId: 'user-1' });
    expect(logEventMock).toHaveBeenCalledTimes(1);
  });

  it('enables the captcha plugin when TURNSTILE_SECRET_KEY is configured', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
    });

    const mod = await importFreshServer();
    const pluginIds = mod.auth.options.plugins.map((plugin: { id: string }) => plugin.id);

    expect(pluginIds).toContain('captcha');
    expect(pluginIds).toContain('two-factor');
  });

  it('does not enable the captcha plugin when TURNSTILE_SECRET_KEY is unset', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
      TURNSTILE_SECRET_KEY: undefined,
    });

    const mod = await importFreshServer();
    const pluginIds = mod.auth.options.plugins.map((plugin: { id: string }) => plugin.id);

    expect(pluginIds).not.toContain('captcha');
    expect(pluginIds).toContain('two-factor');
  });

  it('does not enable the captcha plugin when PUBLIC_TURNSTILE_SITE_KEY is unset', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: undefined,
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
    });

    const mod = await importFreshServer();
    const pluginIds = mod.auth.options.plugins.map((plugin: { id: string }) => plugin.id);

    expect(pluginIds).not.toContain('captcha');
    expect(pluginIds).toContain('two-factor');
  });

  it('uses DEV_HOST as a trusted origin when PUBLIC_URL is unset', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
      PUBLIC_URL: undefined,
      DEV_HOST: 'auth.allowealth.local',
      PORT: '4326',
    });

    const mod = await importFreshServer();
    expect(mod.getAuthBaseURL()).toBe('http://auth.allowealth.local:4326');
    expect(mod.getTrustedOrigins()).toContain('http://auth.allowealth.local:4326');
  });

  it('fails to initialize outside tests when BETTER_AUTH_SECRET is missing', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: undefined,
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
    });

    const mod = await importFreshServer();
    // Access auth.options to trigger lazy initialization
    expect(() => mod.auth.options).toThrow('BETTER_AUTH_SECRET must be set');
  });

  it('fails to initialize in production when Turnstile config is missing', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'prod-better-auth-secret',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: undefined,
      TURNSTILE_SECRET_KEY: undefined,
    });

    const mod = await importFreshServer();
    // Access auth.options to trigger lazy initialization
    expect(() => mod.auth.options).toThrow(
      'PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set outside development and test'
    );
  });

  it('fails to initialize in production when Turnstile config is incomplete', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'prod-better-auth-secret',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: undefined,
    });

    const mod = await importFreshServer();
    // Access auth.options to trigger lazy initialization
    expect(() => mod.auth.options).toThrow(
      'PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set outside development and test'
    );
  });

  describe('protections are on unless NODE_ENV is development or test', () => {
    const PROTECTED_BASE = {
      BETTER_AUTH_SECRET: 'prod-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
    };

    for (const nodeEnv of [undefined, '', 'staging', 'Production', 'preview']) {
      it(`turns rate limits on for NODE_ENV=${JSON.stringify(nodeEnv)}`, async () => {
        setTestEnv({ ...PROTECTED_BASE, NODE_ENV: nodeEnv });

        const mod = await importFreshServer();

        expect(mod.authProtectionsEnabled()).toBe(true);
        expect(mod.auth.options.rateLimit?.enabled).toBe(true);
      });
    }

    it('requires real Google credentials when NODE_ENV is missing', async () => {
      setTestEnv({
        ...PROTECTED_BASE,
        NODE_ENV: undefined,
        GOOGLE_CLIENT_ID: undefined,
        GOOGLE_CLIENT_SECRET: undefined,
      });

      const mod = await importFreshServer();

      expect(() => mod.auth.options).toThrow('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
    });

    it('requires Turnstile when NODE_ENV is an unknown value', async () => {
      setTestEnv({ ...PROTECTED_BASE, NODE_ENV: 'staging', TURNSTILE_SECRET_KEY: undefined });

      const mod = await importFreshServer();

      expect(() => mod.auth.options).toThrow('PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY');
    });

    it('does not trust DEV_HOST when NODE_ENV is missing', async () => {
      setTestEnv({
        ...PROTECTED_BASE,
        NODE_ENV: undefined,
        PUBLIC_URL: 'https://app.example.com',
        DEV_HOST: 'evil.example.net',
      });

      const mod = await importFreshServer();

      expect(mod.getTrustedOrigins().some((o: string) => o.includes('evil.example.net'))).toBe(
        false
      );
    });

    for (const nodeEnv of ['development', 'test']) {
      it(`relaxes protections only for NODE_ENV=${nodeEnv}`, async () => {
        setTestEnv({
          NODE_ENV: nodeEnv,
          BETTER_AUTH_SECRET: 'test-better-auth-secret',
          GOOGLE_CLIENT_ID: undefined,
          GOOGLE_CLIENT_SECRET: undefined,
          PUBLIC_TURNSTILE_SITE_KEY: undefined,
          TURNSTILE_SECRET_KEY: undefined,
        });

        const mod = await importFreshServer();

        expect(mod.authProtectionsEnabled()).toBe(false);
        expect(mod.auth.options.rateLimit?.enabled).toBe(false);
      });
    }
  });

  it('configures explicit Better Auth rate limits and IP headers', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
    });

    const mod = await importFreshServer();

    expect(mod.auth.options.rateLimit?.customRules?.['/sign-in/email']).toEqual({
      window: 15 * 60,
      max: 10,
    });
    expect(mod.auth.options.rateLimit?.customRules?.['/sign-up/email']).toEqual({
      window: 60 * 60,
      max: 5,
    });
    expect(mod.auth.options.rateLimit?.customRules?.['/request-password-reset']).toEqual({
      window: 60 * 60,
      max: 3,
    });
    expect(mod.auth.options.rateLimit?.customRules?.['/sign-in/social']).toEqual({
      window: 15 * 60,
      max: 10,
    });
    expect(mod.auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual([
      'x-allowealth-client-ip',
    ]);
  });

  it('enables Better Auth secondary storage when Upstash cache is configured', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'prod-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      CACHE_DRIVER: 'upstash',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'upstash-token',
    });

    const mod = await importFreshServer();

    expect(mod.auth.options.secondaryStorage).toBeDefined();
    expect(mod.auth.options.rateLimit?.storage).toBe('secondary-storage');
    // The OAuth provider refuses to initialize with secondary storage otherwise.
    expect(mod.auth.options.session?.storeSessionInDatabase).toBe(true);
    await expect(mod.auth.$context).resolves.toBeDefined();
  });

  it('enables Better Auth secondary storage when Redis cache is configured', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'prod-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      CACHE_DRIVER: 'redis',
      REDIS_URL: 'redis://:changeme@localhost:6379',
    });

    const mod = await importFreshServer();

    expect(mod.auth.options.secondaryStorage).toBeDefined();
    expect(mod.auth.options.rateLimit?.storage).toBe('secondary-storage');
  });

  it('configures the MCP OAuth provider with app-owned token hashing', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    });

    const mod = await importFreshServer();
    const { hashOAuthToken } = await import('./oauth-token-hash');
    const provider = mod.auth.options.plugins?.find(
      (plugin: { id: string }) => plugin.id === 'oauth-provider'
    ) as { options: Record<string, unknown> } | undefined;

    expect(provider?.options).toMatchObject({
      loginPage: '/login',
      consentPage: '/oauth/authorize',
      disableJwtPlugin: true,
      accessTokenExpiresIn: 86_400,
      storeTokens: { hash: hashOAuthToken },
    });
    expect(mod.auth.options.session?.storeSessionInDatabase).toBeUndefined();
    await expect(mod.auth.$context).resolves.toBeDefined();
  });

  it('does not throw from password reset delivery callback when email is unavailable', async () => {
    setTestEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'prod-better-auth-secret-1234567890',
      GOOGLE_CLIENT_ID: 'prod-google-client-id',
      GOOGLE_CLIENT_SECRET: 'prod-google-client-secret',
      PUBLIC_TURNSTILE_SITE_KEY: 'turnstile-site-key',
      TURNSTILE_SECRET_KEY: 'turnstile-secret',
      EMAIL_MODE: 'real',
      EMAIL_PROVIDER: '',
      EMAIL_API_KEY: '',
      EMAIL_SENDER_ADDRESS: '',
    });

    const mod = await importFreshServer();

    await expect(
      mod.auth.options.emailAndPassword?.sendResetPassword?.({
        user: { email: 'user@example.com' },
        url: 'https://example.com/reset?token=abc',
      })
    ).resolves.toBeUndefined();
  });
});
