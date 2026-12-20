import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { parse } from 'valibot';
import { accounts, db } from '@/db';
import {
  investmentPerformanceResponseSchema,
  netWorthBreakdownResponseSchema,
} from '@/lib/contracts/fire-analytics';
import { GET as investmentPerformance } from '@/pages/api/reports/investment-performance';
import { GET as netWorthBreakdown } from '@/pages/api/reports/net-worth-breakdown';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
} from '../../../helpers/analytics-workspace';

const HOME = 'account-rows-home';
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;

let home: AnalyticsWorkspace;

async function netWorth(tokenPermissions?: string[]) {
  const response = await netWorthBreakdown(
    routeContext(home.member, 'GET', '/api/reports/net-worth-breakdown', { tokenPermissions })
  );
  expect(response.status).toBe(200);
  return parse(netWorthBreakdownResponseSchema, await dataOf(response));
}

async function performance(tokenPermissions?: string[]) {
  const response = await investmentPerformance(
    routeContext(home.member, 'GET', '/api/reports/investment-performance', { tokenPermissions })
  );
  expect(response.status).toBe(200);
  return parse(investmentPerformanceResponseSchema, await dataOf(response));
}

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME]);
  home = await seedAnalyticsWorkspace(HOME);
  await db
    .update(accounts)
    .set({ last_updated: new Date(Date.now() - SIXTY_DAYS_MS) })
    .where(eq(accounts.id, home.bankAccountId));
});

afterAll(() => removeAnalyticsWorkspaces([HOME]));

describe('rows that name an account need accounts:read', () => {
  test('a signed-in session sees the stale accounts and the per-account performance', async () => {
    const breakdown = await netWorth();
    expect(breakdown.account_rows_withheld).toBe(false);
    expect(breakdown.stale_accounts.map((account) => account.id)).toEqual([home.bankAccountId]);

    const result = await performance();
    expect(result.account_rows_withheld).toBe(false);
    expect(result.accounts.map((account) => account.account_id)).toEqual([home.stockAccountId]);
  });

  test('a token with analytics:read and accounts:read sees the same rows', async () => {
    const granted = ['analytics:read', 'accounts:read'];
    expect((await netWorth(granted)).stale_accounts).toHaveLength(1);
    expect((await performance(granted)).accounts).toHaveLength(1);
  });

  test('a token with analytics:read alone gets the totals without the accounts', async () => {
    const full = await netWorth();
    const limited = await netWorth(['analytics:read']);

    expect(limited.stale_accounts).toEqual([]);
    expect(limited.account_rows_withheld).toBe(true);
    expect(JSON.stringify(limited)).not.toContain('Everyday account');
    // Every aggregate is untouched
    expect({ ...limited, stale_accounts: [], account_rows_withheld: false }).toEqual({
      ...full,
      stale_accounts: [],
    });

    const fullPerformance = await performance();
    const limitedPerformance = await performance(['analytics:read']);
    expect(limitedPerformance.accounts).toEqual([]);
    expect(limitedPerformance.account_rows_withheld).toBe(true);
    expect(JSON.stringify(limitedPerformance)).not.toContain('Index fund');
    expect(limitedPerformance.asset_classes).toEqual(fullPerformance.asset_classes);
  });
});
