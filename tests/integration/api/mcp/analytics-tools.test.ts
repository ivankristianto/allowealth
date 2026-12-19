import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { APIRoute } from 'astro';
import { eq, inArray } from 'drizzle-orm';
import { parse } from 'valibot';
import { db } from '@/db';
import {
  accounts,
  exchangeRates,
  mcpAppPasswords,
  oauthAccessToken,
  oauthClient,
  user as authUsers,
} from '@/db/schema';
import { hashOAuthToken } from '@/lib/auth/oauth-token-hash';
import {
  fireSummaryResponseSchema,
  listExchangeRatesResponseSchema,
  monthlySummaryResponseSchema,
  netWorthBreakdownResponseSchema,
  type NetWorthBreakdownResponse,
} from '@/lib/contracts/fire-analytics';
import { getSeededMcpOAuthClients } from '@/lib/mcp-oauth';
import type { PermissionGrant } from '@/lib/permissions/registry';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { GET as listRates } from '@/pages/api/exchange-rates';
import { GET as fireReport } from '@/pages/api/reports/fire';
import { GET as monthlySummary } from '@/pages/api/reports/monthly-summary';
import { GET as netWorthBreakdown } from '@/pages/api/reports/net-worth-breakdown';
import { McpAppPasswordService } from '@/services/mcp-app-password.service';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
  type RouteUser,
} from '../../../helpers/analytics-workspace';

const HOME = 'mcp-analytics-home';
const OTHER = 'mcp-analytics-other';
const RANGE = { start_date: '2024-03-01', end_date: '2024-03-31' };
const RANGE_QUERY = '?start_date=2024-03-01&end_date=2024-03-31';
const service = new McpAppPasswordService(db);

let post: typeof import('@/pages/api/mcp').POST;
let home: AnalyticsWorkspace;
let other: AnalyticsWorkspace;

interface ToolCallResult {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
}

interface ListedTool {
  name: string;
  inputSchema: { properties?: Record<string, unknown>; required?: string[] };
  annotations?: Record<string, boolean>;
}

async function tokenFor(user: RouteUser, grants: readonly PermissionGrant[]): Promise<string> {
  const { token } = await service.create({
    userId: user.id,
    name: `mcp ${crypto.randomUUID()}`,
    permissions: [...grants],
    expiry: '30',
  });
  return token;
}

function mcpRequest(token: string | null, method: string, params?: Record<string, unknown>) {
  return post({
    request: new Request('http://localhost/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  } as never);
}

async function rpc(token: string, method: string, params?: Record<string, unknown>) {
  const response = await mcpRequest(token, method, params);
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: unknown }).result;
}

async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  return (await rpc(token, 'tools/call', { name, arguments: args })) as ToolCallResult;
}

async function toolJson(token: string, name: string, args: Record<string, unknown> = {}) {
  const result = await callTool(token, name, args);
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0]!.text) as unknown;
}

async function listTools(token: string): Promise<ListedTool[]> {
  return ((await rpc(token, 'tools/list')) as { tools: ListedTool[] }).tools;
}

async function restData(handler: APIRoute, user: RouteUser, path: string) {
  const response = await handler(routeContext(user, 'GET', path));
  expect(response.status).toBe(200);
  return dataOf<unknown>(response);
}

const usdRate = (month: string, rate: string) => ({
  base_currency: 'USD',
  quote_currency: 'IDR',
  month,
  rate,
});

async function removeTokens(): Promise<void> {
  const userIds = [HOME, OTHER].flatMap((id) => [`${id}-admin`, `${id}-member`]);
  await db.delete(mcpAppPasswords).where(inArray(mcpAppPasswords.user_id, userIds));
  await db.delete(oauthAccessToken).where(inArray(oauthAccessToken.userId, userIds));
  await db.delete(authUsers).where(inArray(authUsers.id, userIds));
}

beforeAll(async () => {
  ({ POST: post } = await import('@/pages/api/mcp'));
  await removeTokens();
  await removeAnalyticsWorkspaces([HOME, OTHER]);
  home = await seedAnalyticsWorkspace(HOME);
  other = await seedAnalyticsWorkspace(OTHER);
  await db.insert(exchangeRates).values(
    [
      ['2024-02', '15700'],
      ['2024-03', '15850.5'],
    ].map(([month, rate]) => ({
      id: `${HOME}-rate-${month}`,
      workspace_id: HOME,
      ...usdRate(month!, rate!),
    }))
  );
});

beforeEach(async () => {
  clearRateLimitStore();
  // A user may hold five app passwords, so each test starts with none
  await db
    .delete(mcpAppPasswords)
    .where(inArray(mcpAppPasswords.user_id, [home.admin.id, home.member.id, other.member.id]));
});

afterAll(async () => {
  await removeTokens();
  await removeAnalyticsWorkspaces([HOME, OTHER]);
});

describe('MCP analytics and exchange rate tools', () => {
  test('a read token lists the four read tools with their input schemas', async () => {
    const tools = await listTools(await tokenFor(home.member, ['*:read']));
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    expect(Object.keys(byName.get('get_fire_summary')!.inputSchema.properties!)).toEqual([
      'start_date',
      'end_date',
    ]);
    expect(byName.get('get_fire_summary')!.inputSchema.required).toBeUndefined();
    expect(byName.get('get_monthly_summary')!.inputSchema.required).toEqual([
      'start_date',
      'end_date',
    ]);
    expect(byName.get('get_net_worth_breakdown')!.inputSchema.properties).toEqual({});
    expect(Object.keys(byName.get('list_exchange_rates')!.inputSchema.properties!)).toEqual([
      'base_currency',
      'quote_currency',
      'start_month',
      'end_month',
    ]);
    for (const name of [
      'get_fire_summary',
      'get_monthly_summary',
      'get_net_worth_breakdown',
      'list_exchange_rates',
    ]) {
      expect(byName.get(name)!.annotations).toEqual({ readOnlyHint: true });
    }
  });

  test('the stale accounts need accounts:read next to analytics:read', async () => {
    const staleSince = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await db
      .update(accounts)
      .set({ last_updated: staleSince })
      .where(eq(accounts.id, home.bankAccountId));
    try {
      const both = (await toolJson(
        await tokenFor(home.member, ['analytics:read', 'accounts:read']),
        'get_net_worth_breakdown'
      )) as NetWorthBreakdownResponse;
      const analyticsOnly = (await toolJson(
        await tokenFor(home.member, ['analytics:read']),
        'get_net_worth_breakdown'
      )) as NetWorthBreakdownResponse;

      expect(both.account_rows_withheld).toBe(false);
      expect(both.stale_accounts.map((account) => account.id)).toEqual([home.bankAccountId]);
      expect(analyticsOnly.account_rows_withheld).toBe(true);
      expect(analyticsOnly.stale_accounts).toEqual([]);
      expect(JSON.stringify(analyticsOnly)).not.toContain('Everyday account');
      expect(analyticsOnly.net_worth).toBe(both.net_worth);
      expect(analyticsOnly.by_asset_class).toEqual(both.by_asset_class);
    } finally {
      await db
        .update(accounts)
        .set({ last_updated: new Date() })
        .where(eq(accounts.id, home.bankAccountId));
    }
  });

  test('each read tool returns the contract JSON, equal to the REST payload', async () => {
    const token = await tokenFor(home.member, ['*:read']);

    const monthly = await toolJson(token, 'get_monthly_summary', RANGE);
    expect(parse(monthlySummaryResponseSchema, monthly)).toEqual(monthly as never);
    expect(monthly).toEqual(
      await restData(monthlySummary, home.member, `/api/reports/monthly-summary${RANGE_QUERY}`)
    );
    expect(monthly).toMatchObject({ totals: { income: '20000000', net_burn: '7500001' } });

    const netWorth = await toolJson(token, 'get_net_worth_breakdown');
    expect(parse(netWorthBreakdownResponseSchema, netWorth)).toEqual(netWorth as never);
    expect(netWorth).toEqual(
      await restData(netWorthBreakdown, home.member, '/api/reports/net-worth-breakdown')
    );
    // 25,000,000 IDR plus 1,000 USD at 15,850.5
    expect(netWorth).toMatchObject({ net_worth: '40850500', stale_threshold_days: 30 });

    for (const [args, query] of [
      [{}, ''],
      [RANGE, RANGE_QUERY],
    ] as const) {
      const fire = await toolJson(token, 'get_fire_summary', args);
      expect(parse(fireSummaryResponseSchema, fire)).toEqual(fire as never);
      expect(fire).toEqual(await restData(fireReport, home.member, `/api/reports/fire${query}`));
    }

    const rates = await toolJson(token, 'list_exchange_rates', { start_month: '2024-01' });
    expect(parse(listExchangeRatesResponseSchema, rates)).toEqual(rates as never);
    expect(rates).toEqual(
      await restData(listRates, home.member, '/api/exchange-rates?start_month=2024-01')
    );
    expect(rates).toMatchObject({
      pairs: [
        {
          latest: { month: '2024-03', rate: '15850.5' },
          median_12m: { rate: '15775.25', months_used: 2 },
        },
      ],
    });
  });

  test('tool output carries no JSON numbers for money, rates or percentages', async () => {
    const token = await tokenFor(home.member, ['*:read']);
    const monthly = (await toolJson(token, 'get_monthly_summary', RANGE)) as {
      months: Array<Record<string, unknown>>;
      totals: Record<string, unknown>;
    };
    for (const row of [...monthly.months, monthly.totals]) {
      for (const [key, value] of Object.entries(row)) {
        if (key === 'by_currency' || key === 'month' || key === 'fx_rate_source') continue;
        expect(typeof value === 'string' || value === null).toBe(true);
      }
    }
  });

  test('a token of another workspace gets its own data, never the first workspace', async () => {
    const token = await tokenFor(other.admin, ['*:read']);

    const rates = await toolJson(token, 'list_exchange_rates');
    expect(rates).toEqual({ rates: [], pairs: [], default_fx_rate: null });

    const netWorth = (await toolJson(token, 'get_net_worth_breakdown')) as {
      missing_fx: string[];
      total_assets: string;
    };
    expect(netWorth).toEqual(
      await restData(netWorthBreakdown, other.admin, '/api/reports/net-worth-breakdown')
    );
    expect(netWorth.missing_fx).toEqual(['USD']);
    expect(netWorth.total_assets).toBe('25000000');
  });

  test('a request without a token or with a bad one gets 401', async () => {
    for (const token of [null, 'aw_pat_not-a-real-token', 'garbage']) {
      const response = await mcpRequest(token, 'tools/call', {
        name: 'get_net_worth_breakdown',
        arguments: {},
      });
      expect(response.status).toBe(401);
    }
  });

  test('a token without the permission cannot list or call the tools', async () => {
    const token = await tokenFor(home.member, ['transactions:read', 'reports:read']);
    const names = (await listTools(token)).map((tool) => tool.name);
    expect(names).toEqual(['list_transactions', 'get_token_info']);

    for (const [name, permission] of [
      ['get_fire_summary', 'analytics:read'],
      ['get_monthly_summary', 'analytics:read'],
      ['get_net_worth_breakdown', 'analytics:read'],
      ['list_exchange_rates', 'fx:read'],
    ] as const) {
      expect(await callTool(token, name, RANGE)).toEqual({
        isError: true,
        content: [{ type: 'text', text: `Tool ${name} needs the ${permission} permission.` }],
      });
    }
  });

  test('invalid arguments come back as a tool error', async () => {
    const token = await tokenFor(home.member, ['*:read']);
    const cases: Array<[string, Record<string, unknown>]> = [
      ['get_monthly_summary', {}],
      ['get_monthly_summary', { start_date: '2024-03-31', end_date: '2024-03-01' }],
      ['get_fire_summary', { start_date: '2024-03-01' }],
      ['get_fire_summary', { start_date: '2024-02-30', end_date: '2024-03-01' }],
      ['list_exchange_rates', { base_currency: 'XXX' }],
    ];
    for (const [name, args] of cases) {
      const result = await callTool(token, name, args);
      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toStartWith('Error: ');
    }
  });

  test('there is no tool that writes exchange rates, whatever the token holds', async () => {
    const token = await tokenFor(home.admin, ['*', 'fx:write']);
    const names = (await listTools(token)).map((tool) => tool.name);
    expect(names.filter((name) => name.includes('exchange'))).toEqual(['list_exchange_rates']);

    const result = await callTool(token, 'upsert_exchange_rates', {
      rates: [usdRate('2024-01', '15600.25')],
    });
    expect(result.isError).toBe(true);
    expect(await db.select().from(exchangeRates).where(eq(exchangeRates.month, '2024-01'))).toEqual(
      []
    );
  });

  test('an OAuth token needs the matching scope', async () => {
    const seeded = getSeededMcpOAuthClients()[0]!;
    await db
      .insert(oauthClient)
      .values({
        id: `client-${seeded.clientId}`,
        clientId: seeded.clientId,
        name: seeded.name,
        redirectUris: JSON.stringify(seeded.redirectUris),
        tokenEndpointAuthMethod: seeded.tokenEndpointAuthMethod,
        grantTypes: JSON.stringify(seeded.grantTypes),
        responseTypes: JSON.stringify(seeded.responseTypes),
        requirePKCE: seeded.requirePKCE,
      })
      .onConflictDoNothing();
    // OAuth tokens belong to the Better Auth user row, which shares the app user's id.
    await db.insert(authUsers).values({
      id: home.member.id,
      name: 'Household member',
      email: `${home.member.id}@example.test`,
    });
    const issue = async (scopes: string[]) => {
      const raw = `oauth-${crypto.randomUUID()}`;
      await db.insert(oauthAccessToken).values({
        id: `at-${crypto.randomUUID()}`,
        token: await hashOAuthToken(raw),
        clientId: seeded.clientId,
        userId: home.member.id,
        expiresAt: new Date(Date.now() + 3_600_000),
        scopes: JSON.stringify(scopes),
      });
      return raw;
    };

    const without = await issue(['openid', 'mcp', 'allowealth:reports:read']);
    expect((await callTool(without, 'get_net_worth_breakdown')).isError).toBe(true);

    const withScope = await issue(['openid', 'mcp', 'allowealth:analytics:read']);
    expect(await toolJson(withScope, 'get_net_worth_breakdown')).toMatchObject({
      net_worth: '40850500',
    });
  });
});
