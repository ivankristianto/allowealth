import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { parse } from 'valibot';
import {
  fireProjectionResponseSchema,
  fireSummaryResponseSchema,
} from '@/lib/contracts/fire-analytics';
import { GET as fireReport } from '@/pages/api/reports/fire';
import { GET as fireProjection } from '@/pages/api/reports/fire/projection';
import { exchangeRateService, fireSettingsService } from '@/services';
import {
  dataOf,
  removeAnalyticsWorkspaces,
  routeContext,
  seedAnalyticsWorkspace,
  type AnalyticsWorkspace,
  type RouteUser,
} from '../../../helpers/analytics-workspace';

const HOME = 'fire-projection-home';
const OTHER = 'fire-projection-other';
const PATH = '/api/reports/fire/projection';
const MARCH = 'start_date=2024-03-01&end_date=2024-03-31';
const operator: RouteUser = {
  id: 'fire-projection-operator',
  workspaceId: null,
  role: 'super_admin',
};

let home: AnalyticsWorkspace;
let other: AnalyticsWorkspace;

async function project(user: RouteUser | null, query: string) {
  return fireProjection(routeContext(user, 'GET', `${PATH}?${query}`));
}

async function projectionOf(user: RouteUser, query: string) {
  const response = await project(user, query);
  expect(response.status).toBe(200);
  return parse(fireProjectionResponseSchema, await dataOf(response));
}

beforeAll(async () => {
  await removeAnalyticsWorkspaces([HOME, OTHER]);
  home = await seedAnalyticsWorkspace(HOME);
  other = await seedAnalyticsWorkspace(OTHER);
  for (const workspace of [home, other]) {
    // A rate makes the USD fund count, and a one-month emergency fund leaves cash to deploy
    await exchangeRateService.upsert(workspace.workspaceId, workspace.admin.id, {
      base_currency: 'USD',
      quote_currency: 'IDR',
      month: '2024-03',
      rate: '15900',
    });
    await fireSettingsService.update(workspace.workspaceId, { emergency_fund_months: 1 });
  }
});

afterAll(() => removeAnalyticsWorkspaces([HOME, OTHER]));

describe('GET /api/reports/fire/projection', () => {
  test('projects from the same figures the FIRE summary reports', async () => {
    const summaryResponse = await fireReport(
      routeContext(home.member, 'GET', `/api/reports/fire?${MARCH}`)
    );
    const summary = parse(fireSummaryResponseSchema, await dataOf(summaryResponse));
    const projection = await projectionOf(home.member, `${MARCH}&real_return_pct=5`);

    expect(projection).toMatchObject({
      range: summary.range,
      as_of: summary.as_of,
      currency: 'IDR',
      starting_portfolio: summary.kpis.invested_plus_gold,
      target_multiples: { primary: '25', conservative: '28.6' },
      options: {
        real_return_pct: '5',
        deploy_excess_cash: false,
        redirect_rolloffs: false,
        annual_trim: '0',
      },
    });
    expect(projection.years[0]).toMatchObject({
      index: 0,
      age: null,
      contribution: '0',
      portfolio: summary.kpis.invested_plus_gold,
      target_primary: summary.kpis.fire_number_primary,
      target_conservative: summary.kpis.fire_number_conservative,
    });
    expect(projection.starting_portfolio).toBe('15900000');
    expect(projection.years[1]?.contribution).toBe(summary.kpis.annual_surplus);
    expect(projection.years).toHaveLength(26);
  });

  test('every amount is a decimal string, never a JSON number', async () => {
    const response = await project(home.admin, `${MARCH}&real_return_pct=4.5`);
    const { years } = (await dataOf(response)) as { years: Array<Record<string, unknown>> };

    for (const key of ['contribution', 'portfolio', 'target_primary', 'gap_to_primary']) {
      expect(years.every((year) => typeof year[key] === 'string')).toBe(true);
    }
  });

  test('the controls change the projection', async () => {
    const base = await projectionOf(home.member, `${MARCH}&real_return_pct=4`);
    const faster = await projectionOf(home.member, `${MARCH}&real_return_pct=8`);
    const deployed = await projectionOf(
      home.member,
      `${MARCH}&real_return_pct=4&deploy_excess_cash=true`
    );
    const trimmed = await projectionOf(
      home.member,
      `${MARCH}&real_return_pct=4&annual_trim=1200000`
    );
    const at = (projection: typeof base, index: number) =>
      BigInt(projection.years[index]!.portfolio);

    expect(at(faster, 10)).toBeGreaterThan(at(base, 10));
    expect(at(deployed, 0)).toBeGreaterThan(at(base, 0));
    expect(at(trimmed, 10) - at(base, 10)).toBeGreaterThan(0n);
    expect(BigInt(trimmed.years[0]!.target_primary)).toBeLessThan(
      BigInt(base.years[0]!.target_primary)
    );
    expect(trimmed.options.annual_trim).toBe('1200000');
  });

  test('compares the three options on the same projection', async () => {
    const query = `${MARCH}&real_return_pct=5&stop_work_years=10&part_time_income=999999999`;
    const primary = await projectionOf(home.member, query);
    const cautious = await projectionOf(home.member, `${query}&withdrawal=conservative`);

    expect(primary.comparison).toMatchObject({
      stop_work_index: 10,
      part_time_income: '999999999',
      withdrawal: 'primary',
      part_time: { index: 0, needed: '0' },
    });
    expect(primary.comparison.keep_saving.index).toBe(primary.reaches_primary_index);
    expect(cautious.comparison.keep_saving.index).toBe(cautious.reaches_conservative_index);
    expect(cautious.comparison.stop_saving.needed).toBe(cautious.years[10]!.target_conservative);
  });

  test('uses the default range when no dates are sent', async () => {
    const projection = await projectionOf(home.member, 'real_return_pct=5');

    expect(projection.range.months).toBe(12);
  });

  test('rejects a missing or malformed control', async () => {
    for (const query of [
      MARCH,
      `${MARCH}&real_return_pct=abc`,
      `${MARCH}&real_return_pct=0`,
      `${MARCH}&real_return_pct=31`,
      `${MARCH}&real_return_pct=5&deploy_excess_cash=yes`,
      `${MARCH}&real_return_pct=5&redirect_rolloffs=1`,
      `${MARCH}&real_return_pct=5&annual_trim=-100`,
      `${MARCH}&real_return_pct=5&annual_trim=1e6`,
      `${MARCH}&real_return_pct=5&stop_work_years=-1`,
      `${MARCH}&real_return_pct=5&part_time_income=-1`,
      `${MARCH}&real_return_pct=5&withdrawal=4`,
      'start_date=2024-03-01&real_return_pct=5',
      'start_date=2024-03-31&end_date=2024-03-01&real_return_pct=5',
    ]) {
      const response = await project(home.admin, query);
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error: { code?: string } };
      expect(body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  test('returns 401 without a user and for a super admin', async () => {
    for (const user of [null, operator]) {
      expect((await project(user, `${MARCH}&real_return_pct=5`)).status).toBe(401);
    }
  });

  test('reads only the caller workspace', async () => {
    // Same seed in both workspaces, then one gets a birth year and a different emergency fund
    await fireSettingsService.update(other.workspaceId, {
      birth_year: 1990,
      emergency_fund_months: 0,
    });
    const query = `${MARCH}&real_return_pct=5&deploy_excess_cash=true`;
    const mine = await projectionOf(home.member, query);
    const theirs = await projectionOf(other.member, query);

    expect(mine.years[0]?.age).toBeNull();
    expect(theirs.years[0]?.age).toBe(Number(theirs.as_of.slice(0, 4)) - 1990);
    expect(BigInt(theirs.years[0]!.portfolio)).toBeGreaterThan(BigInt(mine.years[0]!.portfolio));
  });
});
