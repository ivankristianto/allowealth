import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { parse } from 'valibot';
import { accountCashflows, db, exchangeRates, sinkingFunds } from '@/db';
import {
  FIRE_SETTINGS_DEFAULTS,
  accountCashflowSchema,
  fireSettingsSchema,
  fireSummaryResponseSchema,
  investmentPerformanceResponseSchema,
  listExchangeRatesResponseSchema,
  monthlySummaryResponseSchema,
  netWorthBreakdownResponseSchema,
  safeToSpendResponseSchema,
  sinkingFundSchema,
  upsertExchangeRatesResponseSchema,
  type AccountCashflow,
  type ExchangeRate,
  type FireSettings,
  type ListExchangeRatesResponse,
  type NetWorthBreakdownResponse,
  type SinkingFund,
} from '@/lib/contracts/fire-analytics';
import { DELETE as deleteCashflow } from '@/pages/api/accounts/[id]/cashflows/[cashflowId]';
import { GET as listCashflows, POST as createCashflow } from '@/pages/api/accounts/[id]/cashflows';
import { DELETE as deleteRate } from '@/pages/api/exchange-rates/[id]';
import { GET as listRates, POST as upsertRates } from '@/pages/api/exchange-rates';
import { GET as fireReport } from '@/pages/api/reports/fire';
import { GET as nextDeposit } from '@/pages/api/reports/fire/next-deposit';
import { GET as investmentPerformance } from '@/pages/api/reports/investment-performance';
import { GET as monthlySummary } from '@/pages/api/reports/monthly-summary';
import { GET as netWorthBreakdown } from '@/pages/api/reports/net-worth-breakdown';
import { GET as getFireSettings, PUT as putFireSettings } from '@/pages/api/settings/fire';
import { DELETE as deleteFund, PUT as updateFund } from '@/pages/api/sinking-funds/[id]';
import { GET as listFunds, POST as createFund } from '@/pages/api/sinking-funds';
import { GET as safeToSpend } from '@/pages/api/sinking-funds/safe-to-spend';
import {
  accountCashflowService,
  exchangeRateService,
  fireSettingsService,
  sinkingFundService,
} from '@/services';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
  type RouteUser,
} from '../../../helpers/analytics-workspace';

const HOME = 'fire-routes-home';
const OTHER = 'fire-routes-other';
const operator: RouteUser = { id: 'fire-routes-operator', workspaceId: null, role: 'super_admin' };

let home: AnalyticsWorkspace;
let other: AnalyticsWorkspace;

const MARCH = '?start_date=2024-03-01&end_date=2024-03-31';
const usdRate = (month: string, rate: string) => ({
  base_currency: 'USD',
  quote_currency: 'IDR',
  month,
  rate,
});

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code?: string; message: string } }).error;
}

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME, OTHER]);
  home = await seedAnalyticsWorkspace(HOME);
  other = await seedAnalyticsWorkspace(OTHER);
});

afterAll(() => removeAnalyticsWorkspaces([HOME, OTHER]));

const BASE_RATES = [usdRate('2024-02', '15700'), usdRate('2024-03', '15850.123456')] as const;

// Tests run in random order in CI, so each one starts from the same state: two USD rates at
// home, none elsewhere, default FIRE settings, no funds and no cashflow rows. The services do
// the resetting, so their caches stay in step with the rows.
beforeEach(async () => {
  for (const workspace of [home, other]) {
    const { workspaceId } = workspace;
    const { rates } = await exchangeRateService.list(workspaceId);
    for (const rate of rates) await exchangeRateService.delete(workspaceId, rate.id);
    for (const fund of await sinkingFundService.list(workspaceId)) {
      await sinkingFundService.delete(workspaceId, fund.id);
    }
    for (const accountId of [workspace.bankAccountId, workspace.stockAccountId]) {
      for (const row of await accountCashflowService.list(workspaceId, accountId)) {
        await accountCashflowService.delete(workspaceId, row.id);
      }
    }
    await fireSettingsService.update(workspaceId, { ...FIRE_SETTINGS_DEFAULTS });
  }
  await exchangeRateService.upsertMany(home.workspaceId, home.admin.id, [...BASE_RATES]);
});

interface RouteCase {
  name: string;
  handler: APIRoute;
  method: string;
  path: string;
  params?: Record<string, string>;
  body?: unknown;
}

const ROUTES: RouteCase[] = [
  {
    name: 'GET /api/exchange-rates',
    handler: listRates,
    method: 'GET',
    path: '/api/exchange-rates',
  },
  {
    name: 'POST /api/exchange-rates',
    handler: upsertRates,
    method: 'POST',
    path: '/api/exchange-rates',
    body: { rates: [usdRate('2020-01', '14000')] },
  },
  {
    name: 'DELETE /api/exchange-rates/:id',
    handler: deleteRate,
    method: 'DELETE',
    path: '/api/exchange-rates/x',
    params: { id: 'x' },
  },
  { name: 'GET /api/reports/fire', handler: fireReport, method: 'GET', path: '/api/reports/fire' },
  {
    name: 'GET /api/reports/fire/next-deposit',
    handler: nextDeposit,
    method: 'GET',
    path: '/api/reports/fire/next-deposit',
  },
  {
    name: 'GET /api/reports/monthly-summary',
    handler: monthlySummary,
    method: 'GET',
    path: `/api/reports/monthly-summary${MARCH}`,
  },
  {
    name: 'GET /api/reports/net-worth-breakdown',
    handler: netWorthBreakdown,
    method: 'GET',
    path: '/api/reports/net-worth-breakdown',
  },
  {
    name: 'GET /api/reports/investment-performance',
    handler: investmentPerformance,
    method: 'GET',
    path: '/api/reports/investment-performance',
  },
  {
    name: 'GET /api/settings/fire',
    handler: getFireSettings,
    method: 'GET',
    path: '/api/settings/fire',
  },
  {
    name: 'PUT /api/settings/fire',
    handler: putFireSettings,
    method: 'PUT',
    path: '/api/settings/fire',
    body: { emergency_fund_months: 1 },
  },
  { name: 'GET /api/sinking-funds', handler: listFunds, method: 'GET', path: '/api/sinking-funds' },
  {
    name: 'POST /api/sinking-funds',
    handler: createFund,
    method: 'POST',
    path: '/api/sinking-funds',
    body: { name: 'Blocked', target_amount: '1', monthly_allocation: '1', currency: 'IDR' },
  },
  {
    name: 'PUT /api/sinking-funds/:id',
    handler: updateFund,
    method: 'PUT',
    path: '/api/sinking-funds/x',
    params: { id: 'x' },
    body: { name: 'Blocked' },
  },
  {
    name: 'DELETE /api/sinking-funds/:id',
    handler: deleteFund,
    method: 'DELETE',
    path: '/api/sinking-funds/x',
    params: { id: 'x' },
  },
  {
    name: 'GET /api/sinking-funds/safe-to-spend',
    handler: safeToSpend,
    method: 'GET',
    path: '/api/sinking-funds/safe-to-spend',
  },
  {
    name: 'GET /api/accounts/:id/cashflows',
    handler: listCashflows,
    method: 'GET',
    path: '/api/accounts/x/cashflows',
    params: { id: 'x' },
  },
  {
    name: 'POST /api/accounts/:id/cashflows',
    handler: createCashflow,
    method: 'POST',
    path: '/api/accounts/x/cashflows',
    params: { id: 'x' },
    body: { type: 'contribution', amount: '1', date: '2024-01-01' },
  },
  {
    name: 'DELETE /api/accounts/:id/cashflows/:cashflowId',
    handler: deleteCashflow,
    method: 'DELETE',
    path: '/api/accounts/x/cashflows/y',
    params: { id: 'x', cashflowId: 'y' },
  },
];

describe('authentication on every FX, analytics and FIRE route', () => {
  for (const route of ROUTES) {
    test(`${route.name} returns 401 without a user and for a super admin`, async () => {
      for (const user of [null, operator]) {
        const response = await route.handler(
          routeContext(user, route.method, route.path, { params: route.params, body: route.body })
        );
        expect(response.status).toBe(401);
      }
    });
  }

  test('nothing was written by the rejected calls', async () => {
    for (const route of ROUTES) {
      for (const user of [null, operator]) {
        await route.handler(
          routeContext(user, route.method, route.path, { params: route.params, body: route.body })
        );
      }
    }
    expect(await db.select().from(exchangeRates).where(eq(exchangeRates.month, '2020-01'))).toEqual(
      []
    );
    expect(await db.select().from(sinkingFunds).where(eq(sinkingFunds.name, 'Blocked'))).toEqual(
      []
    );
  });
});

describe('/api/exchange-rates', () => {
  const path = '/api/exchange-rates';
  const post = (user: RouteUser, rates: unknown) =>
    upsertRates(routeContext(user, 'POST', path, { body: { rates } }));
  const list = async (user: RouteUser, query = '') =>
    dataOf<ListExchangeRatesResponse>(await listRates(routeContext(user, 'GET', path + query)));

  test('a member upserts rates and reads them back as decimal strings', async () => {
    const response = await post(home.member, [
      usdRate('2024-02', '15700'),
      usdRate('2024-03', '15850.123456'),
    ]);
    expect(response.status).toBe(200);
    const saved = parse(upsertExchangeRatesResponseSchema, await dataOf(response));
    expect(saved.rates.map((rate) => rate.rate)).toEqual(['15700', '15850.123456']);

    const listed = parse(listExchangeRatesResponseSchema, await list(home.member));
    expect(listed.rates.map((rate) => [rate.month, rate.rate])).toEqual([
      ['2024-03', '15850.123456'],
      ['2024-02', '15700'],
    ]);
    expect(listed.pairs).toEqual([
      {
        base_currency: 'USD',
        quote_currency: 'IDR',
        latest: { month: '2024-03', rate: '15850.123456' },
        median_12m: {
          rate: '15775.061728',
          end_month: '2024-03',
          months_used: 2,
          source: 'median',
        },
      },
    ]);
  });

  test('sending the same rates again changes nothing, and a new value replaces in place', async () => {
    const before = await list(home.admin);
    const rates = [usdRate('2024-02', '15700'), usdRate('2024-03', '15850.123456')];

    const again = await dataOf<{ rates: ExchangeRate[] }>(await post(home.admin, rates));
    const afterRepeat = await list(home.admin);
    expect(again.rates.map((rate) => rate.id)).toEqual(
      [...before.rates].reverse().map((rate) => rate.id)
    );
    expect(afterRepeat.rates.map(({ id, month, rate }) => ({ id, month, rate }))).toEqual(
      before.rates.map(({ id, month, rate }) => ({ id, month, rate }))
    );

    await post(home.admin, [usdRate('2024-03', '15900')]);
    const afterChange = await list(home.admin);
    expect(afterChange.rates).toHaveLength(2);
    expect(afterChange.rates[0]).toMatchObject({ id: before.rates[0]!.id, rate: '15900' });
  });

  test('filters by month range and rejects a bad query', async () => {
    const filtered = await list(home.admin, '?start_month=2024-03&end_month=2024-03');
    expect(filtered.rates.map((rate) => rate.month)).toEqual(['2024-03']);

    for (const query of [
      '?base_currency=XXX',
      '?start_month=2024-3',
      '?start_month=2024-05&end_month=2024-01',
    ]) {
      const response = await listRates(routeContext(home.admin, 'GET', path + query));
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }
  });

  const invalidBodies: Array<[string, unknown]> = [
    ['a JSON number as the rate', [{ ...usdRate('2024-04', '1'), rate: 15850.5 }]],
    ['more than 6 decimals', [usdRate('2024-04', '1.1234567')]],
    ['a zero rate', [usdRate('2024-04', '0')]],
    ['exponent notation', [usdRate('2024-04', '1e4')]],
    ['the same currency on both sides', [{ ...usdRate('2024-04', '1'), quote_currency: 'USD' }]],
    ['no rates', []],
    ['more than 240 rates', Array.from({ length: 241 }, () => usdRate('2024-04', '1'))],
    ['the same pair and month twice', [usdRate('2024-04', '1'), usdRate('2024-04', '2')]],
  ];
  for (const [label, rates] of invalidBodies) {
    test(`rejects ${label} and writes nothing`, async () => {
      const response = await post(home.admin, rates);
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
      expect((await list(home.admin)).rates).toHaveLength(2);
    });
  }

  test('another workspace sees none of the rates and cannot delete one', async () => {
    const [rate] = (await list(home.admin)).rates;
    expect((await list(other.admin)).rates).toEqual([]);

    const denied = await deleteRate(
      routeContext(other.admin, 'DELETE', `${path}/${rate!.id}`, { params: { id: rate!.id } })
    );
    expect(denied.status).toBe(404);
    expect((await list(home.admin)).rates).toHaveLength(2);

    await post(other.admin, [usdRate('2024-03', '1')]);
    expect((await list(home.admin)).rates[0]).toMatchObject({
      month: '2024-03',
      rate: '15850.123456',
    });
  });

  test('a member deletes a rate of their own workspace', async () => {
    const saved = await dataOf<{ rates: ExchangeRate[] }>(
      await post(home.member, [usdRate('2023-12', '15400')])
    );
    const id = saved.rates[0]!.id;
    const context = () => routeContext(home.member, 'DELETE', `${path}/${id}`, { params: { id } });

    const deleted = await deleteRate(context());
    expect(deleted.status).toBe(200);
    expect(await dataOf(deleted)).toEqual({ id });
    expect((await deleteRate(context())).status).toBe(404);
  });
});

describe('report routes', () => {
  // Round rates keep the expected totals readable
  beforeEach(async () => {
    await exchangeRateService.upsert(home.workspaceId, home.admin.id, usdRate('2024-03', '15900'));
    await exchangeRateService.upsert(other.workspaceId, other.admin.id, usdRate('2024-03', '1'));
  });

  test('monthly summary returns the month as decimal strings', async () => {
    const response = await monthlySummary(
      routeContext(home.member, 'GET', `/api/reports/monthly-summary${MARCH}`)
    );
    expect(response.status).toBe(200);
    const summary = parse(monthlySummaryResponseSchema, await dataOf(response));
    expect(summary.currency).toBe('IDR');
    expect(summary.months).toHaveLength(1);
    expect(summary.months[0]).toMatchObject({
      month: '2024-03',
      income: '20000000',
      gross_expense: '7500001',
      net_burn: '7500001',
      savings_rate_pct: '62.50',
    });
    expect(summary.totals.income).toBe('20000000');
  });

  test('monthly summary needs both dates, in order', async () => {
    for (const query of [
      '',
      '?start_date=2024-03-01',
      '?start_date=2024-03-31&end_date=2024-03-01',
      '?start_date=2024-02-30&end_date=2024-03-01',
    ]) {
      const response = await monthlySummary(
        routeContext(home.admin, 'GET', `/api/reports/monthly-summary${query}`)
      );
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }
  });

  test('net worth breakdown covers only the caller workspace', async () => {
    const response = await netWorthBreakdown(
      routeContext(home.member, 'GET', '/api/reports/net-worth-breakdown')
    );
    expect(response.status).toBe(200);
    const breakdown = parse(netWorthBreakdownResponseSchema, await dataOf(response));
    // 25,000,000 IDR cash plus 1,000 USD at the latest stored rate of 15,900.
    expect(breakdown).toMatchObject({
      currency: 'IDR',
      total_assets: '40900000',
      total_debt: '0',
      net_worth: '40900000',
      liquid_cash: '25000000',
      investable: '15900000',
      missing_fx: [],
    });

    const elsewhere = await dataOf<NetWorthBreakdownResponse>(
      await netWorthBreakdown(routeContext(other.admin, 'GET', '/api/reports/net-worth-breakdown'))
    );
    expect(elsewhere.fx_rates).toMatchObject([{ base_currency: 'USD', rate: '1' }]);
    expect(elsewhere.total_assets).toBe('25001000');
  });

  test('FIRE summary matches the contract with and without a range', async () => {
    for (const query of ['', MARCH]) {
      const response = await fireReport(
        routeContext(home.admin, 'GET', `/api/reports/fire${query}`)
      );
      expect(response.status).toBe(200);
      const summary = parse(fireSummaryResponseSchema, await dataOf(response));
      expect(summary.kpis.net_worth_spot).toBe('40900000');
      expect(typeof summary.kpis.true_monthly_burn).toBe('string');
    }

    const ranged = parse(
      fireSummaryResponseSchema,
      await dataOf(await fireReport(routeContext(home.admin, 'GET', `/api/reports/fire${MARCH}`)))
    );
    expect(ranged.range).toEqual({ start_date: '2024-03-01', end_date: '2024-03-31', months: 1 });
    expect(ranged.kpis.true_monthly_burn).toBe('7500001');
  });

  test('FIRE summary rejects one date without the other', async () => {
    const response = await fireReport(
      routeContext(home.admin, 'GET', '/api/reports/fire?start_date=2024-03-01')
    );
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  test('investment performance lists only the caller workspace accounts', async () => {
    const response = await investmentPerformance(
      routeContext(home.member, 'GET', '/api/reports/investment-performance')
    );
    expect(response.status).toBe(200);
    const performance = parse(investmentPerformanceResponseSchema, await dataOf(response));
    expect(performance.accounts.map((account) => account.account_id)).toEqual([
      home.stockAccountId,
    ]);
  });
});

describe('/api/settings/fire', () => {
  const path = '/api/settings/fire';
  const get = async (user: RouteUser) =>
    parse(fireSettingsSchema, await dataOf(await getFireSettings(routeContext(user, 'GET', path))));

  test('a member reads defaults, updates part of them and the rest stays', async () => {
    expect(await get(home.member)).toMatchObject({ primary_swr_pct: '4.0', birth_year: null });

    const response = await putFireSettings(
      routeContext(home.member, 'PUT', path, {
        body: { birth_year: 1990, primary_swr_pct: '3.75', default_fx_rate: '16000.5' },
      })
    );
    expect(response.status).toBe(200);
    const updated = await dataOf<FireSettings>(response);
    expect(updated).toEqual(await get(home.admin));
    expect(updated).toMatchObject({
      birth_year: 1990,
      primary_swr_pct: '3.75',
      conservative_swr_pct: '3.5',
      default_fx_rate: '16000.5',
    });
  });

  test('rejects numbers where decimal strings are required', async () => {
    await putFireSettings(
      routeContext(home.admin, 'PUT', path, { body: { primary_swr_pct: '3.75' } })
    );
    for (const body of [
      { primary_swr_pct: 3.75 },
      { default_fx_rate: 16000 },
      { primary_swr_pct: '0' },
      { emergency_fund_months: 1.5 },
    ]) {
      const response = await putFireSettings(routeContext(home.admin, 'PUT', path, { body }));
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }
    expect((await get(home.admin)).primary_swr_pct).toBe('3.75');
  });

  test('the default rate keeps the decimals an inverted pair needs', async () => {
    const response = await putFireSettings(
      routeContext(home.admin, 'PUT', path, { body: { default_fx_rate: '0.0000630909912327' } })
    );
    expect(response.status).toBe(200);
    expect((await get(home.member)).default_fx_rate).toBe('0.0000630909912327');

    const tooFine = await putFireSettings(
      routeContext(home.admin, 'PUT', path, {
        body: { default_fx_rate: '0.0000000000000000001' },
      })
    );
    expect(tooFine.status).toBe(400);
  });

  test('a cautious rate above the withdrawal rate is refused on its field', async () => {
    const refused = async (body: Record<string, string>) => {
      const response = await putFireSettings(routeContext(home.admin, 'PUT', path, { body }));
      expect(response.status).toBe(400);
      return (await response.json()) as {
        error: {
          code: string;
          message: string;
          details: Array<{ path: string[]; message: string }>;
        };
      };
    };
    const message = 'The cautious rate must not be above the withdrawal rate';

    // Both sent together, and one sent against the stored other: the merged record is checked
    for (const body of [
      { primary_swr_pct: '3.0', conservative_swr_pct: '3.5' },
      { conservative_swr_pct: '4.5' },
      { primary_swr_pct: '3.0' },
    ]) {
      const { error } = await refused(body);
      expect(error).toMatchObject({ code: 'VALIDATION_ERROR', message });
      expect(error.details).toEqual([{ path: ['conservative_swr_pct'], message, code: 'check' }]);
    }
    expect(await get(home.admin)).toMatchObject({
      primary_swr_pct: '4.0',
      conservative_swr_pct: '3.5',
    });
  });

  test('another workspace keeps its own settings', async () => {
    expect(await get(other.admin)).toMatchObject({ birth_year: null, primary_swr_pct: '4.0' });
  });
});

describe('/api/sinking-funds', () => {
  const path = '/api/sinking-funds';
  const createCarFund = () =>
    createFund(
      routeContext(home.member, 'POST', path, {
        body: {
          name: 'Car service',
          target_amount: '6000000',
          monthly_allocation: '500000.50',
          currency: 'IDR',
          linked_category_id: home.expenseCategoryId,
          start_month: '2024-01',
        },
      })
    );
  const carFund = async () => parse(sinkingFundSchema, await dataOf(await createCarFund()));

  test('a member creates a fund and it is listed with decimal strings', async () => {
    const response = await createCarFund();
    expect(response.status).toBe(201);
    const fund = parse(sinkingFundSchema, await dataOf(response));
    expect(fund).toMatchObject({
      name: 'Car service',
      monthly_allocation: '500000.5',
      is_active: true,
    });

    const listed = await dataOf<SinkingFund[]>(
      await listFunds(routeContext(home.admin, 'GET', path))
    );
    expect(listed.map((row) => row.id)).toEqual([fund.id]);
  });

  test('rejects invalid input and a category from another workspace', async () => {
    const base = { name: 'Trip', target_amount: '100', monthly_allocation: '10', currency: 'IDR' };
    for (const body of [
      { ...base, target_amount: 100 },
      { ...base, name: '' },
      { ...base, currency: 'XXX' },
      { ...base, start_month: '2024-13' },
    ]) {
      const response = await createFund(routeContext(home.admin, 'POST', path, { body }));
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }

    const foreign = await createFund(
      routeContext(home.admin, 'POST', path, {
        body: { ...base, linked_category_id: other.expenseCategoryId },
      })
    );
    expect(foreign.status).toBe(404);
  });

  test('safe-to-spend subtracts the reserve from liquid cash', async () => {
    const fund = await carFund();
    const response = await safeToSpend(routeContext(home.member, 'GET', `${path}/safe-to-spend`));
    expect(response.status).toBe(200);
    const result = parse(safeToSpendResponseSchema, await dataOf(response));
    expect(result.liquid_cash).toBe('25000000');
    expect(result.funds.map((row) => row.id)).toEqual([fund.id]);
    expect(BigInt(result.safe_to_spend)).toBe(BigInt(result.liquid_cash) - BigInt(result.reserved));
  });

  test('another workspace cannot see, edit or delete the fund', async () => {
    const fund = await carFund();
    const params = { id: fund.id };
    expect(await dataOf(await listFunds(routeContext(other.admin, 'GET', path)))).toEqual([]);

    const edit = await updateFund(
      routeContext(other.admin, 'PUT', `${path}/${fund.id}`, { params, body: { name: 'Taken' } })
    );
    expect(edit.status).toBe(404);
    const remove = await deleteFund(
      routeContext(other.admin, 'DELETE', `${path}/${fund.id}`, { params })
    );
    expect(remove.status).toBe(404);

    const [row] = await db.select().from(sinkingFunds).where(eq(sinkingFunds.id, fund.id));
    expect(row?.name).toBe('Car service');
  });

  test('a member edits and deletes the fund', async () => {
    const fund = await carFund();
    const params = { id: fund.id };
    const invalid = await updateFund(
      routeContext(home.member, 'PUT', `${path}/${fund.id}`, { params, body: { target_amount: 5 } })
    );
    expect(invalid.status).toBe(400);

    const edited = await updateFund(
      routeContext(home.member, 'PUT', `${path}/${fund.id}`, {
        params,
        body: { name: 'Car repairs', is_active: false },
      })
    );
    expect(edited.status).toBe(200);
    expect(await dataOf(edited)).toMatchObject({ name: 'Car repairs', is_active: false });

    const removed = await deleteFund(
      routeContext(home.member, 'DELETE', `${path}/${fund.id}`, { params })
    );
    expect(removed.status).toBe(200);
    expect(await dataOf(await listFunds(routeContext(home.admin, 'GET', path)))).toEqual([]);
  });
});

describe('/api/accounts/:id/cashflows', () => {
  const pathFor = (accountId: string) => `/api/accounts/${accountId}/cashflows`;
  const create = (user: RouteUser, accountId: string, body: unknown) =>
    createCashflow(
      routeContext(user, 'POST', pathFor(accountId), { params: { id: accountId }, body })
    );
  const list = (user: RouteUser, accountId: string) =>
    listCashflows(routeContext(user, 'GET', pathFor(accountId), { params: { id: accountId } }));
  const recordTopUp = () =>
    create(home.member, home.stockAccountId, {
      type: 'contribution',
      amount: '250.75',
      date: '2024-02-15',
      notes: 'Top up',
      // Ignored: the account always comes from the path.
      account_id: other.stockAccountId,
    });
  const topUp = async () => parse(accountCashflowSchema, await dataOf(await recordTopUp()));

  test('a member records a contribution on the account in the path', async () => {
    const response = await recordTopUp();
    expect(response.status).toBe(201);
    const row = parse(accountCashflowSchema, await dataOf(response));
    expect(row).toMatchObject({
      account_id: home.stockAccountId,
      amount: '250.75',
      currency: 'USD',
      date: '2024-02-15',
    });

    const listed = await dataOf<AccountCashflow[]>(await list(home.admin, home.stockAccountId));
    expect(listed.map((item) => item.id)).toEqual([row.id]);
  });

  test('rejects invalid input', async () => {
    const base = { type: 'contribution', amount: '10', date: '2024-02-15' };
    for (const body of [
      { ...base, amount: 10 },
      { ...base, amount: '-1' },
      { ...base, type: 'dividend' },
      { ...base, date: '2024-02-30' },
      { ...base, currency: 'IDR' },
      { ...base, date: '2999-01-01' },
    ]) {
      const response = await create(home.admin, home.stockAccountId, body);
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }
  });

  test('another workspace cannot read, add to or delete from the ledger', async () => {
    const row = await topUp();
    const read = await list(other.admin, home.stockAccountId);
    expect(read.status).toBe(404);
    expect((await errorOf(read)).code).toBe('ACCOUNT_NOT_FOUND');

    const write = await create(other.admin, home.stockAccountId, {
      type: 'withdrawal',
      amount: '1',
      date: '2024-02-15',
    });
    expect(write.status).toBe(404);

    for (const accountId of [home.stockAccountId, other.stockAccountId]) {
      const remove = await deleteCashflow(
        routeContext(other.admin, 'DELETE', `${pathFor(accountId)}/${row.id}`, {
          params: { id: accountId, cashflowId: row.id },
        })
      );
      expect(remove.status).toBe(404);
    }
    expect(
      await db.select().from(accountCashflows).where(eq(accountCashflows.id, row.id))
    ).toHaveLength(1);
  });

  test('a row is deleted only through its own account', async () => {
    const row = await topUp();
    const wrongAccount = await deleteCashflow(
      routeContext(home.member, 'DELETE', `${pathFor(home.bankAccountId)}/${row.id}`, {
        params: { id: home.bankAccountId, cashflowId: row.id },
      })
    );
    expect(wrongAccount.status).toBe(404);

    const removed = await deleteCashflow(
      routeContext(home.member, 'DELETE', `${pathFor(home.stockAccountId)}/${row.id}`, {
        params: { id: home.stockAccountId, cashflowId: row.id },
      })
    );
    expect(removed.status).toBe(200);
    expect(await dataOf(await list(home.admin, home.stockAccountId))).toEqual([]);
  });
});
