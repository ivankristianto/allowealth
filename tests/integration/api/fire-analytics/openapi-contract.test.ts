import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleOpenApiDocument } from '@/lib/openapi/bundle';
import { DELETE as deleteCashflow } from '@/pages/api/accounts/[id]/cashflows/[cashflowId]';
import { GET as listCashflows, POST as createCashflow } from '@/pages/api/accounts/[id]/cashflows';
import { DELETE as deleteRate } from '@/pages/api/exchange-rates/[id]';
import { GET as listRates, POST as upsertRates } from '@/pages/api/exchange-rates';
import { GET as fireReport } from '@/pages/api/reports/fire';
import { GET as nextDeposit } from '@/pages/api/reports/fire/next-deposit';
import { GET as fireProjection } from '@/pages/api/reports/fire/projection';
import { GET as investmentPerformance } from '@/pages/api/reports/investment-performance';
import { GET as monthlySummary } from '@/pages/api/reports/monthly-summary';
import { GET as netWorthBreakdown } from '@/pages/api/reports/net-worth-breakdown';
import { GET as getFireSettings, PUT as putFireSettings } from '@/pages/api/settings/fire';
import { DELETE as deleteFund, PUT as updateFund } from '@/pages/api/sinking-funds/[id]';
import { GET as listFunds, POST as createFund } from '@/pages/api/sinking-funds';
import { GET as safeToSpend } from '@/pages/api/sinking-funds/safe-to-spend';
import {
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
} from '../../../helpers/analytics-workspace';
import { schemaViolations, type OpenApiSchema } from '../../../helpers/openapi-schema-check';

const HOME = 'fire-openapi-home';

interface Operation {
  requestBody?: { content: { 'application/json': { schema: OpenApiSchema } } };
  responses: Record<string, { content?: { 'application/json'?: { schema: OpenApiSchema } } }>;
}

const document = bundleOpenApiDocument((path) => readFileSync(join(process.cwd(), path), 'utf8'));
const paths = document.paths as Record<string, Record<string, Operation>>;

let home: AnalyticsWorkspace;

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME]);
  home = await seedAnalyticsWorkspace(HOME);
});

afterAll(() => removeAnalyticsWorkspaces([HOME]));

interface Call {
  handler: APIRoute;
  method: string;
  /** The OpenAPI path template. */
  template: string;
  params?: Record<string, string>;
  query?: string;
  body?: unknown;
  status?: number;
}

/** Calls the route, checks the documented request body and response schema, returns `data`. */
async function documented<T = unknown>(call: Call): Promise<T> {
  const operation = paths[call.template]?.[call.method.toLowerCase()];
  if (!operation) throw new Error(`${call.method} ${call.template} is not in the OpenAPI document`);

  if (call.body !== undefined) {
    const requestSchema = operation.requestBody?.content['application/json'].schema;
    expect(requestSchema).toBeDefined();
    expect(schemaViolations(document, call.body, requestSchema!)).toEqual([]);
  }

  const path = Object.entries(call.params ?? {}).reduce(
    (current, [name, value]) => current.replace(`{${name}}`, value),
    call.template
  );
  const response = await call.handler(
    routeContext(home.admin, call.method, path + (call.query ?? ''), {
      params: call.params,
      body: call.body,
    })
  );
  const status = call.status ?? 200;
  expect(response.status).toBe(status);

  const responseSchema = operation.responses[String(status)]?.content?.['application/json']?.schema;
  expect(responseSchema).toBeDefined();
  const payload = (await response.json()) as { data: T };
  expect(schemaViolations(document, payload, responseSchema!)).toEqual([]);
  return payload.data;
}

describe('OpenAPI matches what the FX, analytics and FIRE routes return', () => {
  test('exchange rates', async () => {
    const saved = await documented<{ rates: Array<{ id: string }> }>({
      handler: upsertRates,
      method: 'POST',
      template: '/api/exchange-rates',
      body: {
        rates: [
          { base_currency: 'USD', quote_currency: 'IDR', month: '2024-02', rate: '15700' },
          { base_currency: 'USD', quote_currency: 'IDR', month: '2024-03', rate: '15850.125' },
        ],
      },
    });
    await documented({
      handler: listRates,
      method: 'GET',
      template: '/api/exchange-rates',
      query: '?base_currency=USD',
    });
    await documented({
      handler: deleteRate,
      method: 'DELETE',
      template: '/api/exchange-rates/{id}',
      params: { id: saved.rates[0]!.id },
    });
  });

  test('FIRE settings', async () => {
    await documented({ handler: getFireSettings, method: 'GET', template: '/api/settings/fire' });
    await documented({
      handler: putFireSettings,
      method: 'PUT',
      template: '/api/settings/fire',
      body: { birth_year: 1990, target_fire_age: 50, default_fx_rate: '16000' },
    });
  });

  test('next deposit, before and after targets are set', async () => {
    const template = '/api/reports/fire/next-deposit';
    await documented({ handler: nextDeposit, method: 'GET', template });
    await documented({
      handler: putFireSettings,
      method: 'PUT',
      template: '/api/settings/fire',
      body: { target_mix: { stock: 40, bond: 30, mutual_fund: 20, gold: 10 } },
    });
    await documented({ handler: nextDeposit, method: 'GET', template, query: '?deposit=1000000' });
  });

  test('sinking funds and safe-to-spend', async () => {
    const fund = await documented<{ id: string }>({
      handler: createFund,
      method: 'POST',
      template: '/api/sinking-funds',
      status: 201,
      body: {
        name: 'School fees',
        target_amount: '12000000',
        monthly_allocation: '1000000',
        currency: 'IDR',
        linked_category_id: home.expenseCategoryId,
        start_month: '2024-01',
      },
    });
    const params = { id: fund.id };
    await documented({ handler: listFunds, method: 'GET', template: '/api/sinking-funds' });
    await documented({
      handler: safeToSpend,
      method: 'GET',
      template: '/api/sinking-funds/safe-to-spend',
    });
    await documented({
      handler: updateFund,
      method: 'PUT',
      template: '/api/sinking-funds/{id}',
      params,
      body: { monthly_allocation: '1250000.50', linked_category_id: null },
    });
    await documented({
      handler: deleteFund,
      method: 'DELETE',
      template: '/api/sinking-funds/{id}',
      params,
    });
  });

  test('account cashflows and investment performance', async () => {
    const params = { id: home.stockAccountId };
    const row = await documented<{ id: string }>({
      handler: createCashflow,
      method: 'POST',
      template: '/api/accounts/{id}/cashflows',
      params,
      status: 201,
      body: { type: 'contribution', amount: '400', date: '2024-01-15', notes: 'First buy' },
    });
    await documented({
      handler: listCashflows,
      method: 'GET',
      template: '/api/accounts/{id}/cashflows',
      params,
    });
    const performance = await documented<{ accounts: unknown[] }>({
      handler: investmentPerformance,
      method: 'GET',
      template: '/api/reports/investment-performance',
    });
    expect(performance.accounts).toHaveLength(1);
    await documented({
      handler: deleteCashflow,
      method: 'DELETE',
      template: '/api/accounts/{id}/cashflows/{cashflowId}',
      params: { ...params, cashflowId: row.id },
    });
  });

  test('reports', async () => {
    const range = '?start_date=2024-03-01&end_date=2024-03-31';
    const monthly = await documented<{ months: unknown[] }>({
      handler: monthlySummary,
      method: 'GET',
      template: '/api/reports/monthly-summary',
      query: range,
    });
    expect(monthly.months).toHaveLength(1);

    const netWorth = await documented<{ by_asset_class: unknown[]; stale_accounts: unknown[] }>({
      handler: netWorthBreakdown,
      method: 'GET',
      template: '/api/reports/net-worth-breakdown',
    });
    expect(netWorth.by_asset_class.length).toBeGreaterThan(0);

    for (const query of ['', range]) {
      const fire = await documented<{ categories: unknown[]; allocation: unknown }>({
        handler: fireReport,
        method: 'GET',
        template: '/api/reports/fire',
        query,
      });
      expect(fire.allocation).toBeDefined();

      const projection = await documented<{ years: unknown[] }>({
        handler: fireProjection,
        method: 'GET',
        template: '/api/reports/fire/projection',
        query: `${query ? `${query}&` : '?'}real_return_pct=4.5&deploy_excess_cash=true&annual_trim=100000`,
      });
      expect(projection.years.length).toBeGreaterThan(1);
    }
  });

  test('the checker itself reports an undocumented field and a JSON number', () => {
    const schema =
      paths['/api/settings/fire']!.get!.responses['200']!.content!['application/json']!.schema;
    const valid = {
      success: true,
      data: {
        birth_year: null,
        target_fire_age: null,
        default_real_return_pct: '4.5',
        primary_swr_pct: '4.0',
        conservative_swr_pct: '3.5',
        emergency_fund_months: 12,
        default_fx_rate: null,
        target_mix: null,
        classification_reviewed: [],
      },
    };
    expect(schemaViolations(document, valid, schema)).toEqual([]);
    expect(
      schemaViolations(document, { ...valid, data: { ...valid.data, primary_swr_pct: 4 } }, schema)
    ).toEqual(['$.data.primary_swr_pct: expected string, got integer']);
    expect(
      schemaViolations(document, { ...valid, data: { ...valid.data, extra: 1 } }, schema)
    ).toEqual(['$.data.extra: not in the schema']);
  });
});
