import { beforeEach, describe, expect, test } from 'bun:test';
import { parse } from 'valibot';
import { resetCacheManager } from '@/lib/cache';
import { investmentPerformanceResponseSchema } from '@/lib/contracts/fire-analytics';
import { AccountCashflowService } from './account-cashflow.service';
import { ExchangeRateService } from './exchange-rate.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const NOW = new Date('2025-01-01T03:00:00Z');

describe('AccountCashflowService', () => {
  let fixture: FinanceFixture;
  let service: AccountCashflowService;
  let ws: string;
  let user: string;
  let checking: string;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new AccountCashflowService(fixture.memory.db);
    ws = fixture.workspaceId;
    user = fixture.userId;
    checking = fixture.addAccount({ name: 'Checking', type: 'bank_account', balance: '90000000' });
  });

  function setBalance(accountId: string, balance: string) {
    fixture.memory.raw.run('UPDATE accounts SET balance = ? WHERE id = ?', [balance, accountId]);
  }

  describe('ledger', () => {
    test('records a row in the account currency and lists rows oldest first', async () => {
      const fund = fixture.addAccount({ name: 'Bond Fund', type: 'bond', balance: '0' });
      await service.create(ws, user, {
        account_id: fund,
        type: 'withdrawal',
        amount: '500000.50',
        date: '2024-06-01',
      });
      await service.create(ws, user, {
        account_id: fund,
        type: 'contribution',
        amount: '2000000',
        date: '2024-02-01',
        notes: 'Top up',
      });

      expect(await service.list(ws, fund)).toMatchObject([
        {
          type: 'contribution',
          amount: '2000000',
          currency: 'IDR',
          date: '2024-02-01',
          notes: 'Top up',
        },
        {
          type: 'withdrawal',
          amount: '500000.5',
          currency: 'IDR',
          date: '2024-06-01',
          notes: null,
        },
      ]);
    });

    test('refuses a row that repeats a transfer of the same amount, day and direction', async () => {
      const fund = fixture.addAccount({ name: 'Bond Fund', type: 'bond', balance: '0' });
      fixture.addTransaction({
        type: 'transfer',
        amount: '500.00',
        date: '2024-03-04',
        accountId: checking,
        toAccountId: fund,
      });
      const row = { account_id: fund, amount: '500', date: '2024-03-04' } as const;

      const duplicate = service.create(ws, user, { ...row, type: 'contribution' });
      await expect(duplicate).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 });
      expect(await service.list(ws, fund)).toEqual([]);

      // The other direction, another day, another amount and a valuation are different flows
      await service.create(ws, user, { ...row, type: 'withdrawal' });
      await service.create(ws, user, { ...row, type: 'contribution', date: '2024-03-05' });
      await service.create(ws, user, { ...row, type: 'contribution', amount: '500.01' });
      await service.create(ws, user, { ...row, type: 'valuation' });
      expect(await service.list(ws, fund)).toHaveLength(4);
    });

    const rejected: Array<[string, Record<string, unknown>]> = [
      ['a currency other than the account currency', { currency: 'USD' }],
      ['a future date', { date: '2999-01-01' }],
      ['a date that does not exist', { date: '2024-02-30' }],
      ['a negative amount', { amount: '-5' }],
      ['an unknown type', { type: 'dividend' }],
    ];
    for (const [label, overrides] of rejected) {
      test(`rejects ${label}`, async () => {
        const fund = fixture.addAccount({ name: 'Bond Fund', type: 'bond', balance: '0' });
        const attempt = service.create(ws, user, {
          account_id: fund,
          type: 'contribution',
          amount: '100',
          date: '2024-02-01',
          ...overrides,
        } as never);

        await expect(attempt).rejects.toBeInstanceOf(ServiceError);
        expect(await service.list(ws, fund)).toEqual([]);
      });
    }

    test('another workspace cannot write to, read or delete from an account ledger', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      const fund = fixture.addAccount({ name: 'Bond Fund', type: 'bond', balance: '0' });
      const row = await service.create(ws, user, {
        account_id: fund,
        type: 'contribution',
        amount: '100',
        date: '2024-02-01',
      });

      await expect(
        service.create(other.workspaceId, other.userId, {
          account_id: fund,
          type: 'contribution',
          amount: '1',
          date: '2024-02-01',
        })
      ).rejects.toMatchObject({ statusCode: 404 });
      await expect(service.list(other.workspaceId, fund)).rejects.toMatchObject({
        statusCode: 404,
        code: 'ACCOUNT_NOT_FOUND',
      });
      expect(await service.delete(other.workspaceId, row.id)).toBe(false);
      expect(await service.delete(ws, row.id)).toBe(true);
    });

    test('a row is deleted through its own account only when the account is named', async () => {
      const fund = fixture.addAccount({ name: 'Bond Fund', type: 'bond', balance: '0' });
      const stocks = fixture.addAccount({ name: 'Stocks', type: 'stock', balance: '0' });
      const row = await service.create(ws, user, {
        account_id: fund,
        type: 'contribution',
        amount: '100',
        date: '2024-02-01',
      });

      expect(await service.delete(ws, row.id, stocks)).toBe(false);
      expect(await service.list(ws, fund)).toHaveLength(1);
      expect(await service.delete(ws, row.id, fund)).toBe(true);
      expect(await service.list(ws, fund)).toEqual([]);
    });
  });

  describe('getPerformance', () => {
    test('an opening balance alone is the cost basis but gives no gain or XIRR', async () => {
      const fund = fixture.addAccount({
        name: 'Index Fund',
        type: 'mutual_fund',
        balance: '10000000',
        openedAt: '2024-01-02',
      });
      setBalance(fund, '11000000');

      const performance = await service.getPerformance(ws, NOW);

      expect(performance.accounts).toEqual([
        {
          account_id: fund,
          name: 'Index Fund',
          type: 'mutual_fund',
          asset_class: 'mutual_fund',
          currency: 'IDR',
          flows_recorded: false,
          net_invested: '10000000',
          current_value: '11000000',
          unrealized_gain: null,
          unrealized_gain_pct: null,
          xirr_pct: null,
          xirr_status: 'flows_not_recorded',
        },
      ]);
      expect(performance.asset_classes).toMatchObject([
        {
          asset_class: 'mutual_fund',
          accounts_without_flows: 1,
          xirr_status: 'flows_not_recorded',
        },
      ]);
    });

    test('an opening balance with a recorded contribution counts both in the XIRR', async () => {
      const fund = fixture.addAccount({
        name: 'Index Fund',
        type: 'mutual_fund',
        balance: '10000000',
        openedAt: '2024-01-02',
      });
      await service.create(ws, user, {
        account_id: fund,
        type: 'contribution',
        amount: '5000000',
        date: '2024-07-02',
      });
      setBalance(fund, '16000000');

      const { accounts } = await service.getPerformance(ws, NOW);

      expect(accounts[0]).toMatchObject({
        flows_recorded: true,
        net_invested: '15000000',
        unrealized_gain: '1000000',
        unrealized_gain_pct: '6.67',
        xirr_status: 'ok',
      });
      expect(Number(accounts[0]?.xirr_pct)).toBeGreaterThan(6.67);
    });

    test('transfers in are contributions and transfers out are withdrawals', async () => {
      const fund = fixture.addAccount({
        name: 'Stock Account',
        type: 'stock',
        balance: '0',
        openedAt: '2024-01-02',
      });
      fixture.addTransaction({
        type: 'transfer',
        amount: '20000000',
        date: '2024-01-02',
        accountId: checking,
        toAccountId: fund,
      });
      fixture.addTransaction({
        type: 'transfer',
        amount: '10000000',
        date: '2024-07-02',
        accountId: checking,
        toAccountId: fund,
      });
      fixture.addTransaction({
        type: 'transfer',
        amount: '5000000',
        date: '2024-10-01',
        accountId: fund,
        toAccountId: checking,
      });
      fixture.addTransaction({
        type: 'transfer',
        amount: '777',
        date: '2024-10-02',
        accountId: checking,
        toAccountId: fund,
        deleted: true,
      });
      setBalance(fund, '28000000');

      const { accounts } = await service.getPerformance(ws, NOW);

      expect(accounts[0]).toMatchObject({
        net_invested: '25000000',
        current_value: '28000000',
        unrealized_gain: '3000000',
        unrealized_gain_pct: '12.00',
        xirr_status: 'ok',
      });
      expect(Number(accounts[0]?.xirr_pct)).toBeGreaterThan(12);
    });

    test('ledger rows add flows no transfer recorded, and a later valuation sets the value', async () => {
      const gold = fixture.addAccount({
        name: 'Gold Savings',
        type: 'gold',
        balance: '0',
        openedAt: '2024-01-02',
        lastUpdated: '2024-01-02',
      });
      await service.create(ws, user, {
        account_id: gold,
        type: 'contribution',
        amount: '8000000',
        date: '2024-01-02',
      });
      await service.create(ws, user, {
        account_id: gold,
        type: 'valuation',
        amount: '8400000',
        date: '2024-06-01',
      });
      await service.create(ws, user, {
        account_id: gold,
        type: 'valuation',
        amount: '9000000',
        date: '2024-12-01',
      });

      const { accounts } = await service.getPerformance(ws, NOW);

      expect(accounts[0]).toMatchObject({
        asset_class: 'gold',
        net_invested: '8000000',
        current_value: '9000000',
        unrealized_gain: '1000000',
        unrealized_gain_pct: '12.50',
      });
    });

    test('an account balance updated after the last valuation wins over it', async () => {
      const gold = fixture.addAccount({
        name: 'Gold Savings',
        type: 'gold',
        balance: '8000000',
        openedAt: '2024-01-02',
        lastUpdated: '2024-12-20',
      });
      await service.create(ws, user, {
        account_id: gold,
        type: 'valuation',
        amount: '1',
        date: '2024-06-01',
      });

      const { accounts } = await service.getPerformance(ws, NOW);
      expect(accounts[0]?.current_value).toBe('8000000');
    });

    test('reports why there is no XIRR instead of a number', async () => {
      const empty = fixture.addAccount({ name: 'A Empty', type: 'crypto', balance: '0' });
      const sameDay = fixture.addAccount({
        name: 'B Opened Today',
        type: 'bond',
        balance: '5000000',
        openedAt: '2025-01-01',
      });

      const { accounts } = await service.getPerformance(ws, NOW);

      expect(accounts.map((row) => [row.account_id, row.xirr_status, row.xirr_pct])).toEqual([
        [empty, 'no_cashflows', null],
        [sameDay, 'flows_not_recorded', null],
      ]);
      expect(accounts[0]?.unrealized_gain_pct).toBeNull();
    });

    test('leaves out cash, debt and closed accounts', async () => {
      fixture.addAccount({ name: 'Credit Card', type: 'credit_card', balance: '1000' });
      fixture.addAccount({
        name: 'Closed Fund',
        type: 'mutual_fund',
        balance: '1000',
        status: 'closed',
      });

      expect((await service.getPerformance(ws, NOW)).accounts).toEqual([]);
    });

    test('per asset class, converts each flow at its month rate and the value at spot', async () => {
      await new ExchangeRateService(fixture.memory.db).upsertMany(ws, user, [
        { base_currency: 'USD', quote_currency: 'IDR', month: '2024-01', rate: '15000' },
        { base_currency: 'USD', quote_currency: 'IDR', month: '2024-12', rate: '16000' },
      ]);
      const usStocks = fixture.addAccount({
        name: 'US Stocks',
        type: 'stock',
        balance: '0',
        currency: 'USD',
      });
      const localStocks = fixture.addAccount({ name: 'Local Stocks', type: 'stock', balance: '0' });
      for (const [account, amount] of [
        [usStocks, '1000'],
        [localStocks, '10000000'],
      ] as const) {
        await service.create(ws, user, {
          account_id: account,
          type: 'contribution',
          amount,
          date: '2024-01-02',
        });
      }
      setBalance(usStocks, '1100');
      setBalance(localStocks, '10500000');

      const performance = await service.getPerformance(ws, NOW);

      expect(performance.accounts.find((row) => row.account_id === usStocks)).toMatchObject({
        currency: 'USD',
        flows_recorded: true,
        net_invested: '1000.00',
        current_value: '1100.00',
        unrealized_gain: '100.00',
        xirr_pct: '10.0000',
      });
      // In IDR the USD holding cost 15,000,000 and is worth 17,600,000: FX gain included
      expect(performance.asset_classes).toEqual([
        {
          asset_class: 'stock',
          account_count: 2,
          accounts_without_flows: 0,
          net_invested: '25000000',
          current_value: '28100000',
          unrealized_gain: '3100000',
          unrealized_gain_pct: '12.40',
          xirr_pct: '12.4000',
          xirr_status: 'ok',
        },
      ]);
      expect(parse(investmentPerformanceResponseSchema, performance)).toEqual(performance);
    });

    test('one account with only an opening balance withholds its class gain and XIRR', async () => {
      const tracked = fixture.addAccount({ name: 'Tracked Bond', type: 'bond', balance: '0' });
      await service.create(ws, user, {
        account_id: tracked,
        type: 'contribution',
        amount: '3000000',
        date: '2024-01-02',
      });
      setBalance(tracked, '3100000');
      fixture.addAccount({ name: 'Untracked Bond', type: 'bond', balance: '2000000' });

      const { asset_classes } = await service.getPerformance(ws, NOW);

      expect(asset_classes).toEqual([
        {
          asset_class: 'bond',
          account_count: 2,
          accounts_without_flows: 1,
          net_invested: '5000000',
          current_value: '5100000',
          unrealized_gain: null,
          unrealized_gain_pct: null,
          xirr_pct: null,
          xirr_status: 'flows_not_recorded',
        },
      ]);
    });

    test('an empty account does not withhold its class gain and XIRR', async () => {
      const tracked = fixture.addAccount({ name: 'Tracked Coin', type: 'crypto', balance: '0' });
      await service.create(ws, user, {
        account_id: tracked,
        type: 'contribution',
        amount: '1000000',
        date: '2024-01-02',
      });
      setBalance(tracked, '1200000');
      fixture.addAccount({ name: 'Empty Coin', type: 'crypto', balance: '0' });

      const { asset_classes } = await service.getPerformance(ws, NOW);

      expect(asset_classes).toMatchObject([
        {
          asset_class: 'crypto',
          account_count: 2,
          accounts_without_flows: 0,
          unrealized_gain: '200000',
          xirr_status: 'ok',
        },
      ]);
    });

    test('a balance with no opening balance and no flows withholds its class gain', async () => {
      const tracked = fixture.addAccount({ name: 'Tracked Coin', type: 'crypto', balance: '0' });
      await service.create(ws, user, {
        account_id: tracked,
        type: 'contribution',
        amount: '1000000',
        date: '2024-01-02',
      });
      const untracked = fixture.addAccount({
        name: 'Untracked Coin',
        type: 'crypto',
        balance: '0',
      });
      setBalance(untracked, '500000');

      const performance = await service.getPerformance(ws, NOW);

      expect(performance.accounts.find((row) => row.account_id === untracked)).toMatchObject({
        flows_recorded: false,
        unrealized_gain: null,
        xirr_status: 'flows_not_recorded',
      });
      expect(performance.asset_classes[0]).toMatchObject({
        accounts_without_flows: 1,
        unrealized_gain: null,
        xirr_status: 'flows_not_recorded',
      });
    });

    test('keeps an unconvertible account in its own currency and out of the class totals', async () => {
      const usStocks = fixture.addAccount({
        name: 'US Stocks',
        type: 'stock',
        balance: '1000',
        currency: 'USD',
        openedAt: '2024-01-02',
      });

      const performance = await service.getPerformance(ws, NOW);

      expect(performance.accounts[0]).toMatchObject({
        account_id: usStocks,
        net_invested: '1000.00',
      });
      expect(performance.asset_classes).toEqual([]);
      expect(performance.missing_fx).toEqual(['USD']);
    });

    test('never includes another workspace accounts', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      other.addAccount({ name: 'Other Fund', type: 'mutual_fund', balance: '5' });

      expect((await service.getPerformance(ws, NOW)).accounts).toEqual([]);
    });
  });
});
