import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { accountCategories, accountSchedules, accounts, db } from '@/db';
import { POST as createAccount } from '@/pages/api/accounts';
import { POST as closeDeposit } from '@/pages/api/accounts/[id]/time-deposit/close';
import { POST as rolloverDeposit } from '@/pages/api/accounts/[id]/time-deposit/rollover';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
} from '../../../helpers/analytics-workspace';

const HOME = 'time-deposit-home';
let home: AnalyticsWorkspace;

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const DEPOSITS = `${HOME}-deposits`;
const BANKS = `${HOME}-banks`;

async function create(body: Record<string, unknown>) {
  return createAccount(
    routeContext(home.member, 'POST', '/api/accounts', {
      body: { name: 'Sample Deposit', balance: '50000000', currency: 'IDR', ...body },
    })
  );
}

const terms = (overrides: Record<string, unknown> = {}) => ({
  coupon_rate_pct: '4.5',
  purchase_date: day(-92),
  maturity_date: day(-2),
  frequency: 'at_maturity',
  payout_account_id: home.bankAccountId,
  ...overrides,
});

async function stored(id: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.id, id));
  const [schedule] = await db
    .select()
    .from(accountSchedules)
    .where(eq(accountSchedules.account_id, id));
  return { account, schedule };
}

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME]);
  home = await seedAnalyticsWorkspace(HOME);
  await db.insert(accountCategories).values([
    {
      id: BANKS,
      workspace_id: HOME,
      created_by_user_id: home.admin.id,
      name: 'Bank Account',
      is_system: true,
      sort_order: 1,
    },
    {
      id: DEPOSITS,
      workspace_id: HOME,
      created_by_user_id: home.admin.id,
      name: 'Time Deposit',
      is_system: true,
      sort_order: 2,
    },
  ]);
});

afterAll(() => removeAnalyticsWorkspaces([HOME]));

describe('POST /api/accounts with deposit terms', () => {
  test('creates the deposit and its schedule in one request', async () => {
    const response = await create({ categoryId: DEPOSITS, deposit_terms: terms() });
    expect(response.status).toBe(201);
    const { id } = await dataOf<{ id: string }>(response);

    const { account, schedule } = await stored(id);
    expect(account).toMatchObject({
      type: 'time_deposit',
      account_class: 'non_liquid',
      category_id: DEPOSITS,
    });
    expect(schedule).toMatchObject({
      instrument_group: 'time_deposit',
      principal: '50000000',
      coupon_rate_pct: '4.5',
      maturity_date: day(-2),
      payout_account_id: home.bankAccountId,
    });
  });

  test('refuses deposit terms on an account that is not a time deposit', async () => {
    const response = await create({ categoryId: BANKS, deposit_terms: terms() });
    expect(response.status).toBe(400);
  });

  test('refuses terms that mature before they start, writing nothing', async () => {
    const response = await create({
      name: 'Backwards Deposit',
      categoryId: DEPOSITS,
      deposit_terms: terms({ maturity_date: day(-200) }),
    });
    expect(response.status).toBe(400);
    const rows = await db.select().from(accounts).where(eq(accounts.name, 'Backwards Deposit'));
    expect(rows).toEqual([]);
  });
});

describe('maturity actions', () => {
  const rollover = (id: string, body: Record<string, unknown>) =>
    rolloverDeposit(
      routeContext(home.member, 'POST', `/api/accounts/${id}/time-deposit/rollover`, {
        params: { id },
        body,
      })
    );
  const close = (id: string, body: Record<string, unknown>) =>
    closeDeposit(
      routeContext(home.member, 'POST', `/api/accounts/${id}/time-deposit/close`, {
        params: { id },
        body,
      })
    );
  const newDeposit = async (overrides: Record<string, unknown> = {}) => {
    const response = await create({ categoryId: DEPOSITS, deposit_terms: terms(overrides) });
    return (await dataOf<{ id: string }>(response)).id;
  };

  test('rolls a matured deposit into its next term', async () => {
    const id = await newDeposit();
    const response = await rollover(id, { maturity_date: day(88), coupon_rate_pct: '4' });
    expect(response.status).toBe(200);
    expect((await stored(id)).schedule).toMatchObject({
      purchase_date: day(-2),
      maturity_date: day(88),
      coupon_rate_pct: '4',
    });
  });

  test('refuses to roll over a deposit that has not matured', async () => {
    const id = await newDeposit({ purchase_date: day(-10), maturity_date: day(80) });
    const response = await rollover(id, { maturity_date: day(170), coupon_rate_pct: '4' });
    expect(response.status).toBe(400);
  });

  test('closes a matured deposit into a liquid account', async () => {
    const id = await newDeposit();
    const before = (await stored(home.bankAccountId)).account!.balance;
    const response = await close(id, { landing_account_id: home.bankAccountId });
    expect(response.status).toBe(200);
    expect((await stored(id)).account).toMatchObject({ status: 'closed', balance: '0' });
    expect(Number((await stored(home.bankAccountId)).account!.balance)).toBe(
      Number(before) + 50_000_000
    );
  });
});
