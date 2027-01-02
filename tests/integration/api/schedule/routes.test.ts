import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import type { APIRoute } from 'astro';
import { eq, inArray } from 'drizzle-orm';
import {
  accountRateSteps,
  accountScheduleOverrides,
  accountSchedules,
  accounts,
  categories,
  db,
  scheduleReceipts,
  transactions,
} from '@/db';
import type {
  AccountScheduleDetail,
  ExpenseScheduleResponse,
  RateStep,
  ReceiptCandidate,
  ScheduleSettings,
  ScheduleYearResponse,
} from '@/lib/contracts/schedule';
import {
  DELETE as deleteSchedule,
  GET as getSchedule,
  PUT as putSchedule,
} from '@/pages/api/accounts/[id]/schedule';
import {
  DELETE as deleteOverride,
  PUT as putOverride,
} from '@/pages/api/accounts/[id]/schedule/overrides/[month]';
import { POST as postRateStep } from '@/pages/api/accounts/[id]/schedule/rate-steps';
import { DELETE as deleteRateStep } from '@/pages/api/accounts/[id]/schedule/rate-steps/[stepId]';
import { GET as getAccounts } from '@/pages/api/accounts';
import { GET as getAccount } from '@/pages/api/accounts/[id]';
import { GET as getYear } from '@/pages/api/schedule';
import { GET as getExpenses } from '@/pages/api/schedule/expenses';
import { DELETE as unlinkReceipt } from '@/pages/api/schedule/receipts/[transactionId]';
import { GET as listReceipts, POST as linkReceipt } from '@/pages/api/schedule/receipts';
import { GET as getSettings, PUT as putSettings } from '@/pages/api/schedule/settings';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
  type RouteUser,
} from '../../../helpers/analytics-workspace';

const HOME = 'schedule-routes-home';
const OTHER = 'schedule-routes-other';
const operator: RouteUser = {
  id: 'schedule-routes-operator',
  workspaceId: null,
  role: 'super_admin',
};

const TERMS = {
  instrument_group: 'government_bond',
  principal: '500000000',
  coupon_rate_pct: '6.6',
  frequency: 'semiannual',
  first_payment_date: '2025-04-17',
  purchase_date: '2025-01-10',
  maturity_date: '2030-10-17',
};

interface Holding {
  bondId: string;
  receiptId: string;
}

let home: AnalyticsWorkspace;
let other: AnalyticsWorkspace;
let homeData: Holding;
let otherData: Holding;

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code?: string; message: string } }).error;
}

/** A bond account and one passive income transaction that could be its coupon. */
async function seedHolding(workspace: AnalyticsWorkspace): Promise<Holding> {
  const prefix = workspace.workspaceId;
  const bondId = `${prefix}-bond`;
  const receiptId = `${prefix}-coupon`;
  await db.insert(accounts).values({
    id: bondId,
    workspace_id: prefix,
    created_by_user_id: workspace.admin.id,
    name: 'Gov Bond A',
    type: 'bond',
    account_class: 'non_liquid',
    balance: '500000000',
    initial_balance: '500000000',
    currency: 'IDR',
  });
  await db.insert(categories).values({
    id: `${prefix}-interest`,
    workspace_id: prefix,
    created_by_user_id: workspace.admin.id,
    name: 'Interest',
    type: 'income',
    income_source_type: 'passive',
  });
  await db.insert(transactions).values({
    id: receiptId,
    workspace_id: prefix,
    created_by_user_id: workspace.admin.id,
    account_id: workspace.bankAccountId,
    category_id: `${prefix}-interest`,
    type: 'income',
    amount: '16500000',
    currency: 'IDR',
    transaction_date: new Date('2024-04-17T00:00:00Z'),
  });
  return { bondId, receiptId };
}

const schedulePath = (id: string) => `/api/accounts/${id}/schedule`;
const put = (user: RouteUser | null, id: string, body: unknown = TERMS) =>
  putSchedule(routeContext(user, 'PUT', schedulePath(id), { params: { id }, body }));
const detail = async (user: RouteUser, id: string) =>
  dataOf<AccountScheduleDetail>(
    await getSchedule(routeContext(user, 'GET', schedulePath(id), { params: { id } }))
  );
const year = async (user: RouteUser, query = '?year=2027') =>
  dataOf<ScheduleYearResponse>(await getYear(routeContext(user, 'GET', `/api/schedule${query}`)));
const override = (user: RouteUser, id: string, month: string, body: unknown) =>
  putOverride(
    routeContext(user, 'PUT', `${schedulePath(id)}/overrides/${month}`, {
      params: { id, month },
      body,
    })
  );
const link = (user: RouteUser, transactionId: string, accountId: string) =>
  linkReceipt(
    routeContext(user, 'POST', '/api/schedule/receipts', {
      body: { transaction_id: transactionId, account_id: accountId },
    })
  );

// Every test starts from the same two workspaces, so the file passes in any order
beforeEach(async () => {
  await removeAnalyticsWorkspaces([HOME, OTHER]);
  home = await seedAnalyticsWorkspace(HOME);
  other = await seedAnalyticsWorkspace(OTHER);
  homeData = await seedHolding(home);
  otherData = await seedHolding(other);
});

afterAll(() => removeAnalyticsWorkspaces([HOME, OTHER]));

describe('face value and price paid on accounts', () => {
  const read = async (id: string) => {
    const list = await dataOf<Array<Record<string, unknown>>>(
      await getAccounts(routeContext(home.admin, 'GET', '/api/accounts'))
    );
    const one = await dataOf<Record<string, unknown>>(
      await getAccount(routeContext(home.admin, 'GET', `/api/accounts/${id}`, { params: { id } }))
    );
    const fields = ({ balance, face_value, purchase_price }: Record<string, unknown>) => ({
      balance,
      face_value,
      purchase_price,
    });
    const listed = fields(list.find((account) => account.id === id)!);
    expect(fields(one)).toEqual(listed);
    return listed;
  };

  test('both follow the schedule at once, and the balance stays the value now', async () => {
    const { bondId } = homeData;
    const balance = '500000000';
    expect(await read(bondId)).toEqual({ balance, face_value: null, purchase_price: null });
    await put(home.admin, bondId, { ...TERMS, purchase_price: '450000000' });
    expect(await read(bondId)).toEqual({
      balance,
      face_value: '500000000',
      purchase_price: '450000000',
    });
    await put(home.admin, bondId, { ...TERMS, principal: '400000000' });
    expect(await read(bondId)).toEqual({
      balance,
      face_value: '400000000',
      purchase_price: null,
    });
  });

  test('an account that is not a bond has neither', async () => {
    expect(await read(home.bankAccountId)).toMatchObject({
      face_value: null,
      purchase_price: null,
    });
  });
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
  { name: 'GET /api/schedule', handler: getYear, method: 'GET', path: '/api/schedule' },
  {
    name: 'GET /api/schedule/expenses',
    handler: getExpenses,
    method: 'GET',
    path: '/api/schedule/expenses',
  },
  {
    name: 'GET /api/schedule/settings',
    handler: getSettings,
    method: 'GET',
    path: '/api/schedule/settings',
  },
  {
    name: 'PUT /api/schedule/settings',
    handler: putSettings,
    method: 'PUT',
    path: '/api/schedule/settings',
    body: { capital_gain_category_ids: [] },
  },
  {
    name: 'GET /api/schedule/receipts',
    handler: listReceipts,
    method: 'GET',
    path: `/api/schedule/receipts?account_id=${HOME}-bond&month=2024-04`,
  },
  {
    name: 'POST /api/schedule/receipts',
    handler: linkReceipt,
    method: 'POST',
    path: '/api/schedule/receipts',
    body: { transaction_id: `${HOME}-coupon`, account_id: `${HOME}-bond` },
  },
  {
    name: 'DELETE /api/schedule/receipts/:transactionId',
    handler: unlinkReceipt,
    method: 'DELETE',
    path: `/api/schedule/receipts/${HOME}-coupon`,
    params: { transactionId: `${HOME}-coupon` },
  },
  {
    name: 'GET /api/accounts/:id/schedule',
    handler: getSchedule,
    method: 'GET',
    path: schedulePath(`${HOME}-bond`),
    params: { id: `${HOME}-bond` },
  },
  {
    name: 'PUT /api/accounts/:id/schedule',
    handler: putSchedule,
    method: 'PUT',
    path: schedulePath(`${HOME}-bond`),
    params: { id: `${HOME}-bond` },
    body: TERMS,
  },
  {
    name: 'DELETE /api/accounts/:id/schedule',
    handler: deleteSchedule,
    method: 'DELETE',
    path: schedulePath(`${HOME}-bond`),
    params: { id: `${HOME}-bond` },
  },
  {
    name: 'PUT /api/accounts/:id/schedule/overrides/:month',
    handler: putOverride,
    method: 'PUT',
    path: `${schedulePath(`${HOME}-bond`)}/overrides/2027-04`,
    params: { id: `${HOME}-bond`, month: '2027-04' },
    body: { amount: '1' },
  },
  {
    name: 'DELETE /api/accounts/:id/schedule/overrides/:month',
    handler: deleteOverride,
    method: 'DELETE',
    path: `${schedulePath(`${HOME}-bond`)}/overrides/2027-04`,
    params: { id: `${HOME}-bond`, month: '2027-04' },
  },
  {
    name: 'POST /api/accounts/:id/schedule/rate-steps',
    handler: postRateStep,
    method: 'POST',
    path: `${schedulePath(`${HOME}-bond`)}/rate-steps`,
    params: { id: `${HOME}-bond` },
    body: { effective_from: '2027-01-01', rate_pct: '7' },
  },
  {
    name: 'DELETE /api/accounts/:id/schedule/rate-steps/:stepId',
    handler: deleteRateStep,
    method: 'DELETE',
    path: `${schedulePath(`${HOME}-bond`)}/rate-steps/x`,
    params: { id: `${HOME}-bond`, stepId: 'x' },
  },
];

describe('authentication on every schedule route', () => {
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
    const workspaceIds = [HOME, OTHER];
    expect(
      await db
        .select()
        .from(accountSchedules)
        .where(inArray(accountSchedules.workspace_id, workspaceIds))
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(scheduleReceipts)
        .where(inArray(scheduleReceipts.workspace_id, workspaceIds))
    ).toEqual([]);
  });
});

describe('/api/accounts/:id/schedule', () => {
  test('a member saves the terms and the year grid computes the coupons', async () => {
    const response = await put(home.member, homeData.bondId);
    expect(response.status).toBe(200);
    expect(await dataOf(response)).toMatchObject({
      account_id: homeData.bondId,
      principal: '500000000',
    });

    const grid = await year(home.member);
    expect(grid.holdings).toHaveLength(1);
    expect(grid.holdings[0]).toMatchObject({ name: 'Gov Bond A', owner_id: home.admin.id });
    expect(grid.holdings[0]!.cells[3]).toMatchObject({ basis: 'scheduled', amount: '16500000' });
    expect(grid.totals.total).toBe('33000000');
  });

  const invalid: Array<[string, Record<string, unknown>]> = [
    ['no rate on a computed holding', { coupon_rate_pct: null }],
    ['no first payment date on a repeating payment', { first_payment_date: null }],
    ['a JSON number as principal', { principal: 500000000 }],
    ['a zero principal', { principal: '0' }],
    ['maturity before purchase', { maturity_date: '2024-01-01' }],
    ['an unknown group', { instrument_group: 'crypto' }],
    ['an impossible date', { purchase_date: '2025-02-30' }],
  ];
  for (const [label, patch] of invalid) {
    test(`rejects ${label}`, async () => {
      const response = await put(home.admin, homeData.bondId, { ...TERMS, ...patch });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    });
  }

  test('a manual holding needs no rate and computes nothing', async () => {
    const response = await put(home.admin, home.stockAccountId, {
      instrument_group: 'corporate_bond',
      principal: '1000',
      frequency: 'manual',
      purchase_date: '2025-01-10',
    });
    expect(response.status).toBe(200);
    const removed = await deleteSchedule(
      routeContext(home.admin, 'DELETE', schedulePath(home.stockAccountId), {
        params: { id: home.stockAccountId },
      })
    );
    expect(removed.status).toBe(200);
  });

  test('another workspace cannot read, write or delete the schedule', async () => {
    await put(home.admin, homeData.bondId);
    const read = await getSchedule(
      routeContext(other.admin, 'GET', schedulePath(homeData.bondId), {
        params: { id: homeData.bondId },
      })
    );
    expect(read.status).toBe(404);
    expect((await put(other.admin, homeData.bondId, { ...TERMS, principal: '1' })).status).toBe(
      404
    );
    const removed = await deleteSchedule(
      routeContext(other.admin, 'DELETE', schedulePath(homeData.bondId), {
        params: { id: homeData.bondId },
      })
    );
    expect(removed.status).toBe(404);

    expect((await detail(home.admin, homeData.bondId)).schedule?.principal).toBe('500000000');
    expect((await year(other.admin)).holdings).toEqual([]);
  });
});

describe('overrides and rate steps', () => {
  beforeEach(async () => {
    await put(home.admin, homeData.bondId);
  });

  test('an override changes the cell and the totals, and deleting it restores them', async () => {
    const saved = await override(home.member, homeData.bondId, '2027-04', { amount: '17000000' });
    expect(saved.status).toBe(200);
    const edited = await year(home.member);
    expect(edited.holdings[0]!.cells[3]).toMatchObject({
      basis: 'override',
      amount: '17000000',
      computed: '16500000',
      override: '17000000',
    });
    expect(edited.totals.total).toBe('33500000');

    const context = () =>
      routeContext(home.member, 'DELETE', `${schedulePath(homeData.bondId)}/overrides/2027-04`, {
        params: { id: homeData.bondId, month: '2027-04' },
      });
    expect((await deleteOverride(context())).status).toBe(200);
    expect((await deleteOverride(context())).status).toBe(404);
    expect((await year(home.member)).totals.total).toBe('33000000');
  });

  test('rejects a bad month, a negative amount and an account with no schedule', async () => {
    expect((await override(home.admin, homeData.bondId, '2027-4', { amount: '1' })).status).toBe(
      400
    );
    expect((await override(home.admin, homeData.bondId, '2027-04', { amount: '-1' })).status).toBe(
      400
    );
    expect(
      (await override(home.admin, home.bankAccountId, '2027-04', { amount: '1' })).status
    ).toBe(404);
  });

  test('another workspace cannot override a month or add a rate step', async () => {
    expect((await override(other.admin, homeData.bondId, '2027-04', { amount: '1' })).status).toBe(
      404
    );
    const step = await postRateStep(
      routeContext(other.admin, 'POST', `${schedulePath(homeData.bondId)}/rate-steps`, {
        params: { id: homeData.bondId },
        body: { effective_from: '2027-01-01', rate_pct: '9.3' },
      })
    );
    expect(step.status).toBe(404);
    expect(
      await db
        .select()
        .from(accountScheduleOverrides)
        .where(eq(accountScheduleOverrides.account_id, homeData.bondId))
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(accountRateSteps)
        .where(eq(accountRateSteps.account_id, homeData.bondId))
    ).toEqual([]);
  });

  test('a rate step applies from its date and only its own workspace can delete it', async () => {
    const created = await postRateStep(
      routeContext(home.member, 'POST', `${schedulePath(homeData.bondId)}/rate-steps`, {
        params: { id: homeData.bondId },
        body: { effective_from: '2027-04-17', rate_pct: '7' },
      })
    );
    expect(created.status).toBe(201);
    const step = await dataOf<RateStep>(created);
    expect((await year(home.member)).holdings[0]!.cells[9]!.amount).toBe('17500000');

    const remove = (user: RouteUser) =>
      deleteRateStep(
        routeContext(user, 'DELETE', `${schedulePath(homeData.bondId)}/rate-steps/${step.id}`, {
          params: { id: homeData.bondId, stepId: step.id },
        })
      );
    expect((await remove(other.admin)).status).toBe(404);
    expect((await remove(home.member)).status).toBe(200);
    expect((await year(home.member)).holdings[0]!.cells[9]!.amount).toBe('16500000');
  });
});

const EARLIER_TERMS = { ...TERMS, first_payment_date: '2024-04-17', purchase_date: '2024-01-10' };

describe('/api/schedule/receipts', () => {
  beforeEach(async () => {
    await put(home.admin, homeData.bondId);
  });

  test('lists the candidate, links it, and shows it as received in a closed month', async () => {
    const candidates = await dataOf<ReceiptCandidate[]>(
      await listReceipts(
        routeContext(
          home.member,
          'GET',
          `/api/schedule/receipts?account_id=${homeData.bondId}&month=2024-04`
        )
      )
    );
    expect(candidates.map((row) => [row.transaction_id, row.linked])).toEqual([
      [homeData.receiptId, false],
    ]);

    // The schedule starts paying in April 2025, so move it back to cover the 2024 receipt
    await put(home.admin, homeData.bondId, EARLIER_TERMS);
    expect((await link(home.member, homeData.receiptId, homeData.bondId)).status).toBe(201);
    expect((await link(home.member, homeData.receiptId, homeData.bondId)).status).toBe(409);

    const grid = await year(home.member, '?year=2024');
    expect(grid.holdings[0]!.cells[3]).toMatchObject({ basis: 'received', amount: '16500000' });
    expect(grid.realized.passive_income_totals.months[3]).toBe('16500000');
    expect(grid.realized.passive_totals.total).toBe('0');
  });

  test('another workspace cannot link, list or unlink across the boundary', async () => {
    await put(other.admin, otherData.bondId);
    await put(home.admin, homeData.bondId, EARLIER_TERMS);
    expect((await link(home.member, homeData.receiptId, homeData.bondId)).status).toBe(201);
    expect((await link(other.admin, homeData.receiptId, otherData.bondId)).status).toBe(404);
    expect((await link(other.admin, otherData.receiptId, homeData.bondId)).status).toBe(404);
    expect((await link(home.admin, otherData.receiptId, homeData.bondId)).status).toBe(404);

    const listed = await listReceipts(
      routeContext(
        other.admin,
        'GET',
        `/api/schedule/receipts?account_id=${homeData.bondId}&month=2024-04`
      )
    );
    expect(listed.status).toBe(404);

    const unlink = (user: RouteUser) =>
      unlinkReceipt(
        routeContext(user, 'DELETE', `/api/schedule/receipts/${homeData.receiptId}`, {
          params: { transactionId: homeData.receiptId },
        })
      );
    expect((await unlink(other.admin)).status).toBe(404);
    expect((await unlink(home.member)).status).toBe(200);
  });

  test('rejects a salary transaction and a bad query', async () => {
    expect((await link(home.admin, `${HOME}-income`, homeData.bondId)).status).toBe(400);
    const bad = await listReceipts(
      routeContext(
        home.admin,
        'GET',
        `/api/schedule/receipts?account_id=${homeData.bondId}&month=2024`
      )
    );
    expect(bad.status).toBe(400);
    // A year the pages do not accept is a 400, not a failure deeper down
    const ancient = await listReceipts(
      routeContext(
        home.admin,
        'GET',
        `/api/schedule/receipts?account_id=${homeData.bondId}&month=0001-05`
      )
    );
    expect(ancient.status).toBe(400);
  });

  test('a late payment is linked for the month it was due, and a gain is refused', async () => {
    const lateId = `${HOME}-late-coupon`;
    await db.insert(transactions).values({
      id: lateId,
      workspace_id: HOME,
      created_by_user_id: home.admin.id,
      account_id: home.bankAccountId,
      category_id: `${HOME}-interest`,
      type: 'income',
      amount: '16500000',
      currency: 'IDR',
      transaction_date: new Date('2024-05-02T00:00:00Z'),
    });
    await put(home.admin, homeData.bondId, EARLIER_TERMS);
    const linked = await linkReceipt(
      routeContext(home.member, 'POST', '/api/schedule/receipts', {
        body: { transaction_id: lateId, account_id: homeData.bondId, month: '2024-04' },
      })
    );
    expect(linked.status).toBe(201);
    expect(await dataOf(linked)).toMatchObject({ month: '2024-04' });
    const grid = await year(home.member, '?year=2024');
    expect(grid.holdings[0]!.cells[3]).toMatchObject({ basis: 'received', amount: '16500000' });
    expect(grid.holdings[0]!.cells[4]!.amount).toBeNull();

    const settings = await putSettings(
      routeContext(home.admin, 'PUT', '/api/schedule/settings', {
        body: { capital_gain_category_ids: [`${HOME}-interest`] },
      })
    );
    expect(settings.status).toBe(200);
    const refused = await link(home.member, homeData.receiptId, homeData.bondId);
    expect(refused.status).toBe(400);
    expect((await errorOf(refused)).message).toContain('capital gain');
  });
});

describe('/api/schedule and its settings', () => {
  beforeEach(async () => {
    await put(home.admin, homeData.bondId);
  });

  test('rejects a bad year and an owner that is not an id', async () => {
    for (const query of ['?year=27', '?year=abcd', '?owner=a%20b']) {
      const response = await getYear(routeContext(home.admin, 'GET', `/api/schedule${query}`));
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
    }
  });

  test('the owner filter returns only that owner’s holdings', async () => {
    expect((await year(home.admin, `?year=2027&owner=${home.admin.id}`)).holdings).toHaveLength(1);
    expect((await year(home.admin, `?year=2027&owner=${home.member.id}`)).holdings).toEqual([]);
    expect((await year(home.admin, `?year=2027&owner=${other.admin.id}`)).holdings).toEqual([]);
  });

  test('settings are per workspace and reject a category from another one', async () => {
    const save = (user: RouteUser, body: unknown) =>
      putSettings(routeContext(user, 'PUT', '/api/schedule/settings', { body }));
    const read = async (user: RouteUser) =>
      dataOf<ScheduleSettings>(
        await getSettings(routeContext(user, 'GET', '/api/schedule/settings'))
      );

    expect(await read(home.admin)).toEqual({ capital_gain_category_ids: [] });
    expect((await save(home.admin, { capital_gain_category_ids: 'x' })).status).toBe(400);
    expect(
      (await save(home.admin, { capital_gain_category_ids: [`${OTHER}-interest`] })).status
    ).toBe(404);
    expect(
      (await save(home.member, { capital_gain_category_ids: [`${HOME}-interest`] })).status
    ).toBe(200);
    expect(await read(home.admin)).toEqual({ capital_gain_category_ids: [`${HOME}-interest`] });
    expect(await read(other.admin)).toEqual({ capital_gain_category_ids: [] });
  });

  test('the expense schedule answers for the workspace and year', async () => {
    const result = await dataOf<ExpenseScheduleResponse>(
      await getExpenses(routeContext(home.member, 'GET', '/api/schedule/expenses?year=2027'))
    );
    expect(result).toMatchObject({ year: 2027, currency: 'IDR', rows: [] });
    expect(result.months).toHaveLength(12);
  });
});
