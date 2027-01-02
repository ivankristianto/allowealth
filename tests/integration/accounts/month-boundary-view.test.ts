import type { Database as SqliteDriver } from 'bun:sqlite';
import { afterAll, afterEach, beforeAll, describe, expect, it, setSystemTime } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { workspaceMeta, workspaces } from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import { getForecastRealityCheckData } from '@/lib/forecast/server';
import { loadOverviewWealth } from '@/lib/reporting/overview-wealth';
import { accountBalanceHistoryService, accountService } from '@/services';
import { loadAccountsView } from '@/services/accounts-view.service';
import {
  createFinanceFixture,
  type FinanceFixture,
} from '@/services/test-helpers/finance-fixtures';

const WORKSPACE = 'ws-month-boundary';
const JANUARY = { year: 2027, month: 1 };
const timeZone = 'Asia/Jakarta';

describe('the accounts list and the account page early on 1 January in Jakarta', () => {
  let fixture: FinanceFixture;
  let bank: string;

  beforeAll(async () => {
    resetCacheManager();
    const raw = (db as unknown as { $client: SqliteDriver }).$client;
    fixture = createFinanceFixture(WORKSPACE, { db: db as never, raw });
    await db.insert(workspaceMeta).values({
      id: 'meta-month-boundary',
      workspace_id: WORKSPACE,
      meta_key: 'timezone',
      meta_value: timeZone,
    });
    bank = fixture.addAccount({
      name: 'Bank',
      type: 'bank_account',
      balance: '1000000',
      openedAt: '2026-12-10',
    });
    fixture.addTransaction({
      type: 'expense',
      amount: '300000',
      date: '2027-01-01',
      accountId: bank,
    });
    setSystemTime(new Date('2026-12-31T19:00:00Z'));
    await accountService.updateBalance(bank, WORKSPACE, { balance: '900000' });
  });
  afterEach(() => resetCacheManager());
  afterAll(async () => {
    setSystemTime();
    await db.delete(workspaces).where(eq(workspaces.id, WORKSPACE));
    resetCacheManager();
  });

  const listFor = (query = '') =>
    loadAccountsView({
      workspaceId: WORKSPACE,
      userId: fixture.userId,
      query: new URLSearchParams(query),
      now: new Date(),
    });

  it('shows the same gap in both places', async () => {
    const { months } = await accountBalanceHistoryService.getMonths(bank, WORKSPACE, {
      selected: JANUARY,
      current: JANUARY,
      timeZone,
    });
    expect(months.at(-1)!.unexplained.toNumber()).toBe(200000);
    const view = await listFor();
    expect(view.checks).toEqual([
      { kind: 'gap', accountId: bank, name: 'Bank', currency: 'IDR', gap: 200000 },
    ]);
  });

  it('reconciles January with the transactions of the 1st', async () => {
    const view = await listFor();
    expect(view.reconciliation.find((row) => row.currency === 'IDR')).toMatchObject({
      startBalance: 1000000,
      endBalance: 900000,
      expenses: 300000,
      variance: 200000,
    });
  });

  it('keeps December at its own closing balance', async () => {
    const view = await listFor('year=2026&month=12');
    expect(view.accounts.map((account) => account.balance)).toEqual(['1000000']);
  });

  it('hands the workspace time zone to every date label', async () => {
    expect((await listFor()).timeZone).toBe(timeZone);
    expect(await loadOverviewWealth(WORKSPACE, 'IDR')).toMatchObject({
      timeZone,
      latestUpdate: new Date('2026-12-31T19:00:00Z'),
    });
  });

  it('starts the forecast from January', async () => {
    const { summary } = await getForecastRealityCheckData(WORKSPACE);
    expect(summary.latestActualKey).toBe('2027-01');
    expect(summary.latestActualBalance).toBe(900000);
  });
});
