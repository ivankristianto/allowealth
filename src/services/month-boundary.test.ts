import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import * as schema from '@/db/schema/sqlite';
import { monthKey } from '@/lib/accounts/balance-history';
import { resetCacheManager } from '@/lib/cache';
import { AccountBalanceHistoryService } from './account-balance-history.service';
import { AccountService } from './account.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const DECEMBER = { year: 2026, month: 12 };
const JANUARY = { year: 2027, month: 1 };

const SAVES = [
  { zone: 'Asia/Jakarta', local: '31 Dec 23:59', at: '2026-12-31T16:59:00Z', month: DECEMBER },
  { zone: 'Asia/Jakarta', local: '1 Jan 00:00', at: '2026-12-31T17:00:00Z', month: JANUARY },
  { zone: 'Asia/Jakarta', local: '1 Jan 06:59', at: '2026-12-31T23:59:00Z', month: JANUARY },
  { zone: 'Asia/Jakarta', local: '1 Jan 07:00', at: '2027-01-01T00:00:00Z', month: JANUARY },
  { zone: 'America/New_York', local: '31 Dec 19:00', at: '2027-01-01T00:00:00Z', month: DECEMBER },
  { zone: 'America/New_York', local: '31 Dec 23:59', at: '2027-01-01T04:59:00Z', month: DECEMBER },
  { zone: 'America/New_York', local: '1 Jan 00:00', at: '2027-01-01T05:00:00Z', month: JANUARY },
];

describe('the month a saved balance counts in', () => {
  let fixture: FinanceFixture;
  let accounts: AccountService;
  let history: AccountBalanceHistoryService;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    accounts = new AccountService(fixture.memory.db as never);
    history = new AccountBalanceHistoryService(fixture.memory.db as never);
  });
  afterEach(() => {
    setSystemTime();
  });

  const useZone = (zone: string) =>
    fixture.memory.db
      .insert(schema.workspaceMeta)
      .values({
        id: 'timezone',
        workspace_id: fixture.workspaceId,
        meta_key: 'timezone',
        meta_value: zone,
      })
      .run();

  test('runs with the server in UTC', () => {
    expect(new Date(2027, 0, 1).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  for (const { zone, local, at, month } of SAVES) {
    test(`${local} in ${zone} counts in ${monthKey(month)}`, async () => {
      useZone(zone);
      const bank = fixture.addAccount({
        name: 'Bank',
        type: 'bank_account',
        balance: '100',
        openedAt: '2026-12-10',
      });
      setSystemTime(new Date(at));
      await accounts.updateBalance(bank, fixture.workspaceId, { balance: '250' });
      const decemberEnd = month === DECEMBER ? '250' : '100';

      const [snapshot] = await accounts.getSnapshotForMonth(fixture.workspaceId, 2026, 12);
      expect(snapshot?.snapshot_balance).toBe(decemberEnd);
      const [rolledBack] = await accounts.getSnapshotForMonth(fixture.workspaceId, 2027, 0);
      expect(rolledBack?.snapshot_balance).toBe(decemberEnd);
      expect(await accounts.getLastBalanceBefore(bank, fixture.workspaceId, 2027, 1)).toBe(
        decemberEnd
      );

      const { months } = await history.getMonths(bank, fixture.workspaceId, {
        selected: JANUARY,
        current: JANUARY,
        timeZone: zone,
      });
      const [december, january] = months;
      expect(months.map(monthKey)).toEqual(['2026-12', '2027-01']);
      expect(december!.end.toString()).toBe(decemberEnd);
      expect(january!.end.toString()).toBe('250');
      expect(january!.isRecorded).toBe(month === JANUARY);
    });
  }

  test('a transaction on the 1st belongs to January, whatever the zone', async () => {
    useZone('America/New_York');
    const bank = fixture.addAccount({
      name: 'Bank',
      type: 'bank_account',
      balance: '100',
      openedAt: '2026-12-10',
    });
    for (const [date, amount] of [
      ['2026-12-31', '5'],
      ['2027-01-01', '7'],
    ] as const) {
      fixture.addTransaction({ type: 'expense', amount, date, accountId: bank });
    }
    const { months } = await history.getMonths(bank, fixture.workspaceId, {
      selected: JANUARY,
      current: JANUARY,
      timeZone: 'America/New_York',
    });
    expect(months.map((month) => month.moneyOut.toString())).toEqual(['5', '7']);
  });
});
