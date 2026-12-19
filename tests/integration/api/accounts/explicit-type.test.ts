import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { accountCategories, accounts, db } from '@/db';
import { ACCOUNT_TYPE_CATEGORY_MISMATCH } from '@/lib/constants/account-categories';
import { PUT as updateAccount } from '@/pages/api/accounts/[id]';
import { POST as createAccount } from '@/pages/api/accounts';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
} from '../../../helpers/analytics-workspace';

const HOME = 'explicit-type-home';
const OTHER = 'explicit-type-other';

let home: AnalyticsWorkspace;
let other: AnalyticsWorkspace;

const category = (suffix: string) => `${HOME}-${suffix}`;

interface AccountRow {
  id: string;
  type: string;
  account_class: string;
  category_id: string | null;
}

async function create(body: Record<string, unknown>, user = home.member) {
  return createAccount(
    routeContext(user, 'POST', '/api/accounts', {
      body: { name: 'Savings bars', balance: '1000', currency: 'IDR', ...body },
    })
  );
}

async function update(id: string, body: Record<string, unknown>, user = home.member) {
  return updateAccount(routeContext(user, 'PUT', `/api/accounts/${id}`, { params: { id }, body }));
}

async function stored(id: string) {
  const [row] = await db.select().from(accounts).where(eq(accounts.id, id));
  return { type: row?.type, account_class: row?.account_class, category_id: row?.category_id };
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code?: string } }).error.code;
}

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME, OTHER]);
  home = await seedAnalyticsWorkspace(HOME);
  other = await seedAnalyticsWorkspace(OTHER);
  const row = (suffix: string, name: string, flags: { system?: boolean; liability?: boolean }) => ({
    id: category(suffix),
    workspace_id: HOME,
    created_by_user_id: home.admin.id,
    name,
    is_system: flags.system ?? false,
    is_liability: flags.liability ?? false,
  });
  await db
    .insert(accountCategories)
    .values([
      row('other', 'Other', { system: true }),
      row('metals', 'Commodities & Precious Metals', { system: true }),
      row('bank', 'Bank Account', { system: true }),
      row('card', 'Credit Card', { system: true, liability: true }),
      row('custom', 'Long-term holdings', {}),
      row('custom-debt', 'Family loans', { liability: true }),
    ]);
});

afterAll(() => removeAnalyticsWorkspaces([HOME, OTHER]));

describe('POST /api/accounts with a category and an explicit type', () => {
  for (const type of ['gold', 'insurance_cash_value', 'retirement'] as const) {
    test(`stores ${type} and keeps the category`, async () => {
      const response = await create({ categoryId: category('metals'), type });
      expect(response.status).toBe(201);
      const account = await dataOf<AccountRow>(response);
      expect(account).toMatchObject({ type, category_id: category('metals') });
      expect(await stored(account.id)).toEqual({
        type,
        account_class: 'non_liquid',
        category_id: category('metals'),
      });
    });
  }

  test('accepts the explicit type on a custom asset category', async () => {
    const response = await create({ categoryId: category('custom'), type: 'retirement' });
    expect(response.status).toBe(201);
    expect(await dataOf<AccountRow>(response)).toMatchObject({
      type: 'retirement',
      category_id: category('custom'),
    });
  });

  test('any other type sent with a category is still derived from the category', async () => {
    const fromBank = await dataOf<AccountRow>(
      await create({ categoryId: category('bank'), type: 'stock' })
    );
    expect(fromBank.type).toBe('bank_account');

    const fromCustom = await dataOf<AccountRow>(
      await create({ categoryId: category('custom'), type: 'stock' })
    );
    expect(fromCustom.type).toBe('other');
  });

  for (const suffix of ['bank', 'card', 'custom-debt']) {
    test(`rejects gold on the ${suffix} category and creates nothing`, async () => {
      const before = await db.select().from(accounts).where(eq(accounts.workspace_id, HOME));
      const response = await create({ categoryId: category(suffix), type: 'gold' });
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe(ACCOUNT_TYPE_CATEGORY_MISMATCH);
      expect(await db.select().from(accounts).where(eq(accounts.workspace_id, HOME))).toHaveLength(
        before.length
      );
    });
  }

  test('rejects a type that is not an account type', async () => {
    const response = await create({ categoryId: category('metals'), type: 'silver' });
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('VALIDATION_ERROR');
  });
});

describe('PUT /api/accounts/:id with a category and an explicit type', () => {
  let accountId: string;

  // A fresh account per test, so no test relies on what an earlier one left behind
  beforeEach(async () => {
    const account = await dataOf<AccountRow>(await create({ categoryId: category('other') }));
    expect(account.type).toBe('other');
    accountId = account.id;
  });

  async function reclassify(suffix: string, type: string) {
    expect((await update(accountId, { categoryId: category(suffix), type })).status).toBe(200);
  }

  test('reclassifies an other account to gold and keeps the category sent', async () => {
    const response = await update(accountId, { categoryId: category('metals'), type: 'gold' });
    expect(response.status).toBe(200);
    expect(await stored(accountId)).toEqual({
      type: 'gold',
      account_class: 'non_liquid',
      category_id: category('metals'),
    });
  });

  test('a later edit that sends only the category keeps the explicit type', async () => {
    await reclassify('metals', 'gold');
    expect(
      (await update(accountId, { name: 'Renamed', categoryId: category('metals') })).status
    ).toBe(200);
    expect((await stored(accountId)).type).toBe('gold');

    expect((await update(accountId, { categoryId: category('custom') })).status).toBe(200);
    expect(await stored(accountId)).toMatchObject({
      type: 'gold',
      category_id: category('custom'),
    });

    expect((await update(accountId, { name: 'Renamed again' })).status).toBe(200);
    expect(await stored(accountId)).toMatchObject({
      type: 'gold',
      category_id: category('custom'),
    });
  });

  test('a type no category is asked to hold does not undo the explicit type', async () => {
    await reclassify('custom', 'gold');
    expect(
      (await update(accountId, { categoryId: category('custom'), type: 'stock' })).status
    ).toBe(200);
    expect((await stored(accountId)).type).toBe('gold');
  });

  test('other sent with the category clears the explicit type in one save', async () => {
    await reclassify('custom', 'retirement');
    expect(
      (await update(accountId, { categoryId: category('custom'), type: 'other' })).status
    ).toBe(200);
    expect(await stored(accountId)).toEqual({
      type: 'other',
      account_class: 'non_liquid',
      category_id: category('custom'),
    });
  });

  test('other sent alone clears the explicit type and keeps the category', async () => {
    await reclassify('metals', 'gold');
    expect((await update(accountId, { type: 'other' })).status).toBe(200);
    expect(await stored(accountId)).toMatchObject({
      type: 'other',
      category_id: category('metals'),
    });
  });

  test('other sent with a category that has its own type still takes the category type', async () => {
    expect((await update(accountId, { categoryId: category('bank'), type: 'other' })).status).toBe(
      200
    );
    expect((await stored(accountId)).type).toBe('bank_account');
  });

  test('switching between the three types works with or without the category', async () => {
    await update(accountId, { categoryId: category('custom'), type: 'retirement' });
    expect((await stored(accountId)).type).toBe('retirement');

    expect((await update(accountId, { type: 'insurance_cash_value' })).status).toBe(200);
    expect(await stored(accountId)).toMatchObject({
      type: 'insurance_cash_value',
      category_id: category('custom'),
    });
  });

  test('rejects an explicit type that contradicts the category and changes nothing', async () => {
    await reclassify('custom', 'insurance_cash_value');
    for (const suffix of ['bank', 'card', 'custom-debt']) {
      const response = await update(accountId, { categoryId: category(suffix), type: 'gold' });
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe(ACCOUNT_TYPE_CATEGORY_MISMATCH);
    }
    expect(await stored(accountId)).toMatchObject({
      type: 'insurance_cash_value',
      category_id: category('custom'),
    });
  });

  test('moving to a category with its own type replaces the explicit type', async () => {
    await reclassify('metals', 'gold');
    expect((await update(accountId, { categoryId: category('bank') })).status).toBe(200);
    expect(await stored(accountId)).toEqual({
      type: 'bank_account',
      account_class: 'liquid',
      category_id: category('bank'),
    });

    const typeOnly = await update(accountId, { type: 'gold' });
    expect(typeOnly.status).toBe(400);
    expect(await errorCode(typeOnly)).toBe(ACCOUNT_TYPE_CATEGORY_MISMATCH);
  });

  test('another workspace cannot reclassify the account or use the category', async () => {
    const foreignAccount = await update(accountId, { type: 'gold' }, other.admin);
    expect(foreignAccount.status).toBe(404);

    const foreignCategory = await update(
      other.bankAccountId,
      { categoryId: category('metals'), type: 'gold' },
      other.admin
    );
    expect(foreignCategory.status).toBe(404);
    expect((await stored(other.bankAccountId)).type).toBe('bank_account');
    expect((await stored(accountId)).type).toBe('other');
  });

  test('an unauthenticated caller gets 401', async () => {
    const response = await updateAccount(
      routeContext(null, 'PUT', `/api/accounts/${accountId}`, {
        params: { id: accountId },
        body: { type: 'gold' },
      })
    );
    expect(response.status).toBe(401);
  });
});
