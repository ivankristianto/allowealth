import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Glob } from 'bun';
import {
  ANY_VALID_TOKEN,
  APP_PASSWORD_REST_ROUTES,
  authorizeAppPasswordRequest,
  missingPermission,
  requiredPermission,
} from '@/lib/app-password-rest-access';
import { PERMISSION_IDS, expandPermissionGrants } from '@/lib/permissions/registry';

const API_DIR = join(process.cwd(), 'src/pages/api');
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

interface FileRoute {
  template: string;
  concretePath: string;
  methods: string[];
}

/** Every Astro API route on disk, as an OpenAPI-style template plus a sample concrete path. */
function listFileRoutes(): FileRoute[] {
  const routes: FileRoute[] = [];
  for (const file of new Glob('**/*.ts').scanSync(API_DIR)) {
    if (file.endsWith('.test.ts')) continue;
    const source = readFileSync(join(API_DIR, file), 'utf8');
    const exported = [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE|ALL)\b/g)].map(
      (match) => match[1]
    );
    const methods = exported.includes('ALL') ? [...HTTP_METHODS] : exported;
    const routePath = `/api/${relative('.', file)
      .replace(/\.ts$/, '')
      .replace(/(^|\/)index$/, '')}`.replace(/\/$/, '');
    routes.push({
      template: routePath.replace(/\[\.\.\.[^\]]+\]/g, '{rest}').replace(/\[([^\]]+)\]/g, '{$1}'),
      concretePath: routePath
        .replace(/\[\.\.\.[^\]]+\]/g, 'sign-in/email')
        .replace(/\[[^\]]+\]/g, 'abc123XYZ_-'),
      methods,
    });
  }
  return routes;
}

const READ_PERMISSIONS = expandPermissionGrants(['*:read']);
const ALL_PERMISSIONS = expandPermissionGrants(['*']);

describe('requiredPermission and missingPermission', () => {
  const transactions = APP_PASSWORD_REST_ROUTES.find((rule) => rule.path === '/api/transactions')!;

  test('looks a method up in any case, HEAD as GET, and is undefined for an unlisted one', () => {
    expect(requiredPermission(transactions, 'post')).toBe('transactions:create');
    expect(requiredPermission(transactions, 'HEAD')).toBe('transactions:read');
    expect(requiredPermission(transactions, 'DELETE')).toBeUndefined();
    expect(requiredPermission(transactions, 'constructor')).toBeUndefined();
  });

  test('names the missing permission; the any-valid-token marker is never missing', () => {
    expect(missingPermission(ANY_VALID_TOKEN, [])).toBeNull();
    expect(missingPermission('transactions:read', [])).toBe('transactions:read');
    expect(missingPermission('transactions:read', ['transactions:read'])).toBeNull();
  });
});

describe('authorizeAppPasswordRequest', () => {
  test('a read token may GET an allowlisted route', () => {
    expect(authorizeAppPasswordRequest('GET', '/api/transactions', READ_PERMISSIONS)).toEqual({
      allowed: true,
    });
    expect(
      authorizeAppPasswordRequest('HEAD', '/api/budget/overview', READ_PERMISSIONS).allowed
    ).toBe(true);
  });

  test('a missing permission is denied and named', () => {
    expect(authorizeAppPasswordRequest('POST', '/api/transactions', READ_PERMISSIONS)).toEqual({
      allowed: false,
      code: 'APP_PASSWORD_PERMISSION_MISSING',
      message: 'This app password does not have the transactions:create permission',
      details: { permission: 'transactions:create' },
    });
  });

  test('HEAD needs the permission of GET', () => {
    expect(authorizeAppPasswordRequest('HEAD', '/api/budgets', ['budgets:read']).allowed).toBe(
      true
    );
    expect(authorizeAppPasswordRequest('HEAD', '/api/budgets', ['accounts:read'])).toMatchObject({
      allowed: false,
      code: 'APP_PASSWORD_PERMISSION_MISSING',
      details: { permission: 'budgets:read' },
    });
  });

  test('each method needs its own permission, whatever else the token holds', () => {
    const permissions = ['transactions:create', 'budgets:read'] as const;
    expect(authorizeAppPasswordRequest('POST', '/api/transactions', permissions).allowed).toBe(
      true
    );
    expect(authorizeAppPasswordRequest('GET', '/api/budgets/abc123', permissions).allowed).toBe(
      true
    );
    expect(authorizeAppPasswordRequest('GET', '/api/transactions', permissions)).toMatchObject({
      details: { permission: 'transactions:read' },
    });
    expect(
      authorizeAppPasswordRequest('PUT', '/api/transactions/abc123', permissions)
    ).toMatchObject({ details: { permission: 'transactions:update' } });
  });

  test('the OpenAPI document needs no permission', () => {
    expect(authorizeAppPasswordRequest('GET', '/api/openapi.json', []).allowed).toBe(true);
    expect(authorizeAppPasswordRequest('GET', '/api/accounts', [])).toMatchObject({
      code: 'APP_PASSWORD_PERMISSION_MISSING',
    });
  });

  test('a read-write token may write to allowlisted write routes', () => {
    expect(authorizeAppPasswordRequest('POST', '/api/transactions', ALL_PERMISSIONS).allowed).toBe(
      true
    );
    expect(
      authorizeAppPasswordRequest(
        'POST',
        '/api/recurring/occurrences/occ_1/confirm',
        ALL_PERMISSIONS
      ).allowed
    ).toBe(true);
  });

  test('routes outside the allowlist are denied for every permission set', () => {
    for (const path of [
      '/api/user/app-passwords',
      '/api/user/password',
      '/api/admin/overview',
      '/api/auth/sign-in/email',
      '/api/security/activity',
      '/api/installer/setup',
      '/api/onboarding/budgets',
      '/api/workspace/invitations',
      '/api/mcp',
    ]) {
      expect(authorizeAppPasswordRequest('GET', path, PERMISSION_IDS)).toMatchObject({
        allowed: false,
        code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED',
      });
    }
  });

  test('opt-in backfill routes require their explicit opt-in permissions', () => {
    expect(authorizeAppPasswordRequest('POST', '/api/accounts', ALL_PERMISSIONS)).toMatchObject({
      allowed: false,
      code: 'APP_PASSWORD_PERMISSION_MISSING',
      details: { permission: 'accounts:write' },
    });
    expect(authorizeAppPasswordRequest('POST', '/api/accounts', ['accounts:write']).allowed).toBe(
      true
    );
    expect(
      authorizeAppPasswordRequest('GET', '/api/workspace/members', READ_PERMISSIONS)
    ).toMatchObject({
      allowed: false,
      code: 'APP_PASSWORD_PERMISSION_MISSING',
      details: { permission: 'members:read' },
    });
    expect(
      authorizeAppPasswordRequest('GET', '/api/workspace/members', ['members:read']).allowed
    ).toBe(true);
  });

  test('an unlisted method is a route error, not a missing permission', () => {
    expect(authorizeAppPasswordRequest('DELETE', '/api/accounts/abc123', [])).toMatchObject({
      allowed: false,
      code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED',
    });
  });

  test('workspace settings are read-only', () => {
    expect(
      authorizeAppPasswordRequest('GET', '/api/workspace/settings', READ_PERMISSIONS).allowed
    ).toBe(true);
    expect(
      authorizeAppPasswordRequest('PUT', '/api/workspace/settings', ALL_PERMISSIONS)
    ).toMatchObject({ allowed: false, code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED' });
  });

  test('an {id} rule does not open a static sibling route', () => {
    for (const [method, path] of [
      ['DELETE', '/api/transactions/bulk'],
      ['PUT', '/api/transactions/import'],
      ['GET', '/api/accounts/transfer'],
      ['POST', '/api/accounts/transfer'],
      ['PUT', '/api/accounts/transfer/tx-1'],
      ['GET', '/api/budgets/initialize'],
      ['PUT', '/api/recurring/calendar'],
    ] as const) {
      expect(authorizeAppPasswordRequest(method, path, ALL_PERMISSIONS).allowed).toBe(false);
    }
  });

  test('IDs with dots or encoded separators do not match', () => {
    expect(
      authorizeAppPasswordRequest('GET', '/api/transactions/..%2Fuser', ALL_PERMISSIONS).allowed
    ).toBe(false);
    expect(
      authorizeAppPasswordRequest('GET', '/api/transactions/a.b', ALL_PERMISSIONS).allowed
    ).toBe(false);
  });

  test('a trailing slash matches the same rule', () => {
    expect(authorizeAppPasswordRequest('GET', '/api/transactions/', READ_PERMISSIONS).allowed).toBe(
      true
    );
  });
});

describe('FX, analytics, FIRE and sinking fund routes', () => {
  const READS = [
    ['/api/exchange-rates', 'fx:read'],
    ['/api/reports/fire', 'analytics:read'],
    ['/api/reports/fire/projection', 'analytics:read'],
    ['/api/reports/fire/next-deposit', 'analytics:read'],
    ['/api/reports/monthly-summary', 'analytics:read'],
    ['/api/reports/net-worth-breakdown', 'analytics:read'],
    ['/api/reports/investment-performance', 'analytics:read'],
    ['/api/settings/fire', 'analytics:read'],
    ['/api/sinking-funds', 'funds:read'],
    ['/api/sinking-funds/safe-to-spend', 'funds:read'],
    ['/api/accounts/abc123/cashflows', 'accounts:read'],
  ] as const;
  const WRITES = [
    ['POST', '/api/exchange-rates', 'fx:write'],
    ['DELETE', '/api/exchange-rates/abc123', 'fx:write'],
    ['PUT', '/api/settings/fire', 'analytics:write'],
    ['POST', '/api/sinking-funds', 'funds:write'],
    ['PUT', '/api/sinking-funds/abc123', 'funds:write'],
    ['DELETE', '/api/sinking-funds/abc123', 'funds:write'],
    ['POST', '/api/accounts/abc123/cashflows', 'accounts:write'],
    ['DELETE', '/api/accounts/abc123/cashflows/def456', 'accounts:write'],
  ] as const;

  for (const [path, permission] of READS) {
    test(`GET ${path} needs ${permission}, which the read preset holds`, () => {
      expect(authorizeAppPasswordRequest('GET', path, READ_PERMISSIONS).allowed).toBe(true);
      expect(authorizeAppPasswordRequest('GET', path, [permission]).allowed).toBe(true);
      expect(
        authorizeAppPasswordRequest(
          'GET',
          path,
          PERMISSION_IDS.filter((candidate) => candidate !== permission)
        )
      ).toMatchObject({ code: 'APP_PASSWORD_PERMISSION_MISSING', details: { permission } });
    });
  }

  for (const [method, path, permission] of WRITES) {
    test(`${method} ${path} is closed to both presets and opens only with ${permission}`, () => {
      for (const preset of [READ_PERMISSIONS, ALL_PERMISSIONS]) {
        expect(authorizeAppPasswordRequest(method, path, preset)).toMatchObject({
          allowed: false,
          code: 'APP_PASSWORD_PERMISSION_MISSING',
          details: { permission },
        });
      }
      expect(authorizeAppPasswordRequest(method, path, [permission]).allowed).toBe(true);
    });
  }

  test('the fund {id} rule does not open safe-to-spend, and methods without a rule stay closed', () => {
    for (const [method, path] of [
      ['PUT', '/api/sinking-funds/safe-to-spend'],
      ['DELETE', '/api/sinking-funds/safe-to-spend'],
      ['PUT', '/api/exchange-rates/abc123'],
      ['POST', '/api/reports/fire'],
      ['POST', '/api/reports/fire/projection'],
      ['DELETE', '/api/settings/fire'],
      ['PUT', '/api/accounts/abc123/cashflows/def456'],
      ['DELETE', '/api/accounts/abc123/cashflows'],
      ['DELETE', '/api/accounts/abc123/cashflows/a.b'],
    ] as const) {
      expect(authorizeAppPasswordRequest(method, path, PERMISSION_IDS)).toMatchObject({
        allowed: false,
        code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED',
      });
    }
  });
});

describe('schedule routes need every scope whose rows they return', () => {
  const CASES = [
    ['GET', '/api/schedule', ['analytics:read', 'accounts:read']],
    ['GET', '/api/schedule/expenses', ['analytics:read', 'recurring:read']],
    ['GET', '/api/schedule/settings', ['analytics:read']],
    ['PUT', '/api/schedule/settings', ['analytics:write']],
    ['GET', '/api/schedule/receipts', ['accounts:read', 'transactions:read']],
    ['POST', '/api/schedule/receipts', ['accounts:write', 'transactions:update']],
    ['DELETE', '/api/schedule/receipts/tx123', ['accounts:write', 'transactions:update']],
    ['GET', '/api/schedule/payments', ['accounts:read', 'transactions:read', 'recurring:read']],
    [
      'POST',
      '/api/schedule/payments',
      ['accounts:write', 'accounts:read', 'transactions:read', 'transactions:create'],
    ],
    ['GET', '/api/accounts/abc123/schedule', ['accounts:read']],
    ['PUT', '/api/accounts/abc123/schedule', ['accounts:write']],
    ['DELETE', '/api/accounts/abc123/schedule', ['accounts:write']],
    ['PUT', '/api/accounts/abc123/schedule/overrides/2027-04', ['accounts:write']],
    ['DELETE', '/api/accounts/abc123/schedule/overrides/2027-04', ['accounts:write']],
    ['POST', '/api/accounts/abc123/schedule/rate-steps', ['accounts:write']],
    ['DELETE', '/api/accounts/abc123/schedule/rate-steps/step1', ['accounts:write']],
  ] as const;

  for (const [method, path, needed] of CASES) {
    test(`${method} ${path} opens with ${needed.join(' and ')} and with nothing less`, () => {
      expect(authorizeAppPasswordRequest(method, path, needed).allowed).toBe(true);
      for (const withheld of needed) {
        expect(
          authorizeAppPasswordRequest(
            method,
            path,
            PERMISSION_IDS.filter((candidate) => candidate !== withheld)
          )
        ).toMatchObject({
          allowed: false,
          code: 'APP_PASSWORD_PERMISSION_MISSING',
          details: { permission: withheld },
        });
      }
    });
  }

  test('a dashboard token with analytics:read alone reads no holding, template or transaction', () => {
    for (const path of ['/api/schedule', '/api/schedule/expenses', '/api/schedule/receipts']) {
      expect(authorizeAppPasswordRequest('GET', path, ['analytics:read']).allowed).toBe(false);
    }
    expect(authorizeAppPasswordRequest('HEAD', '/api/schedule', ['analytics:read'])).toMatchObject({
      details: { permission: 'accounts:read' },
    });
  });

  test('recording a payment needs the transaction scopes, not the schedule scope alone', () => {
    expect(
      authorizeAppPasswordRequest('POST', '/api/schedule/payments', ['accounts:write'])
    ).toMatchObject({ allowed: false, code: 'APP_PASSWORD_PERMISSION_MISSING' });
    expect(
      authorizeAppPasswordRequest('POST', '/api/schedule/payments', [
        'transactions:create',
        'transactions:read',
        'accounts:read',
      ])
    ).toMatchObject({ allowed: false, details: { permission: 'accounts:write' } });
  });

  test('ending a recurring template stays closed to app passwords, like pause and cancel', () => {
    expect(
      authorizeAppPasswordRequest('POST', '/api/recurring/tpl123/complete', PERMISSION_IDS)
    ).toMatchObject({ code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED' });
  });

  test('the schedule form partials stay closed to app passwords', () => {
    for (const path of ['/api/schedule/cell', '/api/schedule/terms']) {
      expect(authorizeAppPasswordRequest('GET', path, PERMISSION_IDS)).toMatchObject({
        code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED',
      });
    }
  });
});

describe('allowlist against the routes on disk', () => {
  const fileRoutes = listFileRoutes();

  test('every allowlist entry is a real route exporting those methods', () => {
    const missing = APP_PASSWORD_REST_ROUTES.flatMap((rule) => {
      const fileRoute = fileRoutes.find((route) => route.template === rule.path);
      return rule.methods
        .filter((method) => !fileRoute?.methods.includes(method))
        .map((method) => `${method} ${rule.path}`);
    });
    expect(missing).toEqual([]);
  });

  test('a token holding every permission reaches exactly the allowlisted route and method pairs', () => {
    const mismatches = fileRoutes.flatMap((route) => {
      const rule = APP_PASSWORD_REST_ROUTES.find((candidate) => candidate.path === route.template);
      return route.methods
        .filter((method) => {
          const listed =
            (rule?.methods as readonly string[] | undefined)?.includes(method) ?? false;
          return (
            authorizeAppPasswordRequest(method, route.concretePath, PERMISSION_IDS).allowed !==
            listed
          );
        })
        .map((method) => `${method} ${route.concretePath}`);
    });
    expect(fileRoutes.length).toBeGreaterThan(50);
    expect(mismatches).toEqual([]);
  });
});
