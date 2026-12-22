import { beforeEach, describe, expect, it } from 'bun:test';
import { createContext } from 'astro/middleware';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realAppLock from '@/lib/app-lock/server';
import * as realAuthentication from '@/middleware/auth';
import * as realInstaller from '@/middleware/installer';
import * as realMigrationService from '@/services/migration.service';

let mockPending = false;
let locked = false;
let rememberedPath: string | undefined;
const rememberAppLockPath = realAppLock.rememberAppLockPath;

mockModuleForFile('@/middleware/installer', realInstaller, () => ({
  installerGuard: (_context: unknown, next: () => Promise<Response>) => next(),
}));
mockModuleForFile('@/middleware/auth', realAuthentication, () => ({
  authentication: (_context: unknown, next: () => Promise<Response>) => next(),
}));
mockModuleForFile('@/lib/app-lock/server', realAppLock, () => ({
  boundSession: async ({ locals }: { locals: App.Locals }) =>
    locals.user && {
      account: locals.user.id,
      session: 'session',
      profile: 'profile',
      enabled: locked,
    },
  rememberAppLockPath: (...args: Parameters<typeof realAppLock.rememberAppLockPath>) => {
    rememberedPath = args[1];
    return rememberAppLockPath(...args);
  },
}));

mockModuleForFile('@/services/migration.service', realMigrationService, () => ({
  MigrationService: {
    isMigrationPending: async () => mockPending,
  },
}));

const { onRequest } = await import('@/middleware');
const { GET: appLockStatus } = await import('@/pages/api/app-lock');

const next = () => Promise.resolve(new Response('OK', { status: 200 }));

describe('production middleware chain', () => {
  beforeEach(() => {
    locked = false;
    rememberedPath = undefined;
  });

  const route = async (pathname: string, role?: NonNullable<App.Locals['user']>['role']) => {
    const context = createContext({
      defaultLocale: '',
      request: new Request(`http://localhost${pathname}`, { headers: { Accept: 'text/html' } }),
      locals: {
        user: role
          ? {
              id: 'actor',
              role,
              email: 'actor@example.com',
              name: 'Fixture',
              workspaceId: null,
              avatarUrl: null,
              deletedAt: null,
            }
          : null,
      },
    });
    const response = await onRequest(context, async () =>
      pathname === '/api/app-lock' ? appLockStatus(context) : next()
    );
    if (!(response instanceof Response)) throw new Error('Middleware did not return a response');
    return response;
  };

  it('lets a super admin follow the pending migration redirect to Upgrade', async () => {
    mockPending = true;
    const response = await route('/admin', 'super_admin');
    expect(response.headers.get('location')).toBe('/upgrade');
    expect((await route('/upgrade', 'super_admin')).status).toBe(200);
  });

  it('checks App Lock status while an upgrade is pending', async () => {
    mockPending = true;
    const status = await route('/api/app-lock', 'super_admin');
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ enabled: false });
    expect((await route('/api/app-lock', 'member')).status).toBe(503);
  });

  it('sends a locked super admin to App Lock with Upgrade as the return path', async () => {
    mockPending = true;
    locked = true;
    const entry = await route('/admin', 'super_admin');
    expect(entry.headers.get('location')).toBe('/upgrade');
    const upgrade = await route('/upgrade', 'super_admin');
    expect(upgrade.status).toBe(303);
    expect(upgrade.headers.get('location')).toMatch(/^\/app-lock\?return=.+/);
    expect(rememberedPath).toBe('/upgrade');
    const status = await route('/api/app-lock', 'super_admin');
    expect(await status.json()).toEqual({ enabled: true });
  });

  it('keeps Upgrade restricted while a migration is pending', async () => {
    mockPending = true;
    expect((await route('/upgrade')).headers.get('location')).toBe('/login?redirect=%2Fupgrade');
    expect((await route('/upgrade', 'member')).headers.get('location')).toBe('/dashboard');
    expect((await route('/dashboard', 'member')).status).toBe(503);
    expect((await route('/api/admin/upgrade/run', 'member')).status).toBe(403);
  });

  it('restores normal navigation when the migration is complete', async () => {
    mockPending = false;
    expect((await route('/upgrade', 'super_admin')).headers.get('location')).toBe('/admin');
    expect((await route('/admin', 'super_admin')).status).toBe(200);
    expect((await route('/dashboard', 'member')).status).toBe(200);
  });

  it('lets the ready check through without the app middleware', async () => {
    mockPending = true;
    const ready = await route('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.headers.get('content-security-policy')).toBeNull();
    expect((await route('/api/ready/other')).status).toBe(503);
  });
});
