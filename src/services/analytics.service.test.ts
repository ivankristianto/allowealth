import { beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { parse } from 'valibot';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import {
  fireSummaryResponseSchema,
  monthlySummaryResponseSchema,
  netWorthBreakdownResponseSchema,
  nextDepositResponseSchema,
} from '@/lib/contracts/fire-analytics';
import type { AccountType } from '@/lib/types/account';
import { AccountService } from './account.service';
import { AnalyticsService } from './analytics.service';
import { AccountCashflowService } from './account-cashflow.service';
import { ExchangeRateService } from './exchange-rate.service';
import { FireSettingsService } from './fire-settings.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';
import { WorkspaceMetaService } from './workspace-meta.service';

const NOW = new Date('2025-07-10T03:00:00Z');
const Q1 = { start_date: '2025-01-01', end_date: '2025-03-31' };

describe('AnalyticsService', () => {
  let fixture: FinanceFixture;
  let service: AnalyticsService;
  let ws: string;
  let checking: string;
  let usdSavings: string;

  beforeEach(async () => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new AnalyticsService(fixture.memory.db);
    ws = fixture.workspaceId;
    checking = fixture.addAccount({
      name: 'Checking',
      type: 'bank_account',
      balance: '50000000',
      lastUpdated: '2025-07-01',
    });
    usdSavings = fixture.addAccount({
      name: 'USD Savings',
      type: 'bank_account',
      balance: '1000.50',
      currency: 'USD',
      lastUpdated: '2025-07-05',
    });
    await new ExchangeRateService(fixture.memory.db).upsertMany(ws, fixture.userId, [
      { base_currency: 'USD', quote_currency: 'IDR', month: '2025-01', rate: '16000' },
      { base_currency: 'USD', quote_currency: 'IDR', month: '2025-02', rate: '16500' },
      { base_currency: 'USD', quote_currency: 'IDR', month: '2025-06', rate: '16200' },
    ]);
  });

  describe('getMonthlySummary', () => {
    test('transfers never count as income or expense', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const groceries = fixture.addCategory({ name: 'Groceries' });
      const brokerage = fixture.addAccount({ name: 'Brokerage', type: 'stock', balance: '0' });
      fixture.addTransaction({
        type: 'income',
        amount: '30000000',
        date: '2025-01-25',
        accountId: checking,
        categoryId: salary,
      });
      fixture.addTransaction({
        type: 'expense',
        amount: '9000000',
        date: '2025-01-10',
        accountId: checking,
        categoryId: groceries,
      });
      fixture.addTransaction({
        type: 'transfer',
        amount: '15000000',
        date: '2025-01-26',
        accountId: checking,
        toAccountId: brokerage,
      });

      const summary = await service.getMonthlySummary(ws, Q1);

      expect(summary.months[0]).toMatchObject({
        month: '2025-01',
        income: '30000000',
        gross_expense: '9000000',
        net_burn: '9000000',
        savings_rate_pct: '70.00',
      });
      expect(summary.totals.gross_expense).toBe('9000000');
    });

    test('pass-through and forced savings come from the category intent', async () => {
      const groceries = fixture.addCategory({ name: 'Groceries' });
      const workTravel = fixture.addCategory({ name: 'Work Travel', intent: 'pass_through' });
      const pension = fixture.addCategory({ name: 'Pension Fund', intent: 'forced_savings' });
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const refund = fixture.addCategory({
        name: 'Expense Refund',
        type: 'income',
        intent: 'pass_through',
      });
      const add = (type: 'income' | 'expense', amount: string, categoryId: string) =>
        fixture.addTransaction({
          type,
          amount,
          date: '2025-02-14',
          accountId: checking,
          categoryId,
        });
      add('income', '25000000', salary);
      add('income', '3000000', refund);
      add('expense', '10000000', groceries);
      add('expense', '3000000', workTravel);
      add('expense', '2000000', pension);

      const summary = await service.getMonthlySummary(ws, Q1);

      expect(summary.months[1]).toMatchObject({
        month: '2025-02',
        income: '25000000',
        gross_expense: '15000000',
        pass_through: '3000000',
        forced_savings: '2000000',
        net_burn: '10000000',
        savings_rate_pct: '60.00',
      });
    });

    test('converts each month at its own rate and reports the rate used', async () => {
      const software = fixture.addCategory({ name: 'Software' });
      for (const date of ['2025-01-05', '2025-02-05', '2025-03-05']) {
        fixture.addTransaction({
          type: 'expense',
          amount: '100.25',
          currency: 'USD',
          date,
          accountId: usdSavings,
          categoryId: software,
        });
      }

      const summary = await service.getMonthlySummary(ws, Q1);

      expect(
        summary.months.map((month) => [month.fx_rate, month.fx_rate_source, month.gross_expense])
      ).toEqual([
        ['16000', 'spot', '1604000'],
        ['16500', 'spot', '1654125'],
        ['16500', 'previous_month', '1654125'],
      ]);
      expect(summary.totals.gross_expense).toBe('4912250');
    });

    test('ignores deleted transactions and anything outside the range, ends included', async () => {
      const groceries = fixture.addCategory({ name: 'Groceries' });
      const add = (date: string, amount: string, deleted = false) =>
        fixture.addTransaction({
          type: 'expense',
          amount,
          date,
          accountId: checking,
          categoryId: groceries,
          deleted,
        });
      add('2024-12-31', '1');
      add('2025-01-01', '10');
      add('2025-03-31', '100');
      add('2025-04-01', '1000');
      add('2025-02-10', '10000', true);

      const summary = await service.getMonthlySummary(ws, Q1);

      expect(summary.range).toEqual({ ...Q1, months: 3 });
      expect(summary.months.map((month) => month.gross_expense)).toEqual(['10', '0', '100']);
    });

    test('sums amounts with cents exactly', async () => {
      const groceries = fixture.addCategory({ name: 'Groceries' });
      for (const amount of ['10.10', '20.20', '0.01', '0.02']) {
        fixture.addTransaction({
          type: 'expense',
          amount,
          currency: 'USD',
          date: '2025-01-15',
          accountId: usdSavings,
          categoryId: groceries,
        });
      }

      const summary = await service.getMonthlySummary(ws, Q1);

      expect(summary.months[0]?.by_currency).toEqual([
        { currency: 'USD', income: '0', gross_expense: '30.33' },
      ]);
      expect(summary.months[0]?.gross_expense).toBe('485280');
    });

    test('rejects a reversed, malformed or oversized range', async () => {
      const cases = [
        { start_date: '2025-03-01', end_date: '2025-01-01' },
        { start_date: '2025-02-30', end_date: '2025-03-01' },
        { start_date: '2010-01-01', end_date: '2025-01-01' },
      ];
      for (const range of cases) {
        await expect(service.getMonthlySummary(ws, range)).rejects.toBeInstanceOf(ServiceError);
      }
    });

    test('matches the committed response schema', async () => {
      const summary = await service.getMonthlySummary(ws, Q1);
      expect(parse(monthlySummaryResponseSchema, summary)).toEqual(summary);
    });

    test('never includes another workspace transactions', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      const otherAccount = other.addAccount({ name: 'Other', type: 'bank_account', balance: '1' });
      other.addTransaction({
        type: 'expense',
        amount: '999999',
        date: '2025-01-15',
        accountId: otherAccount,
        categoryId: other.addCategory({ name: 'Other Spend' }),
      });

      const summary = await service.getMonthlySummary(ws, Q1);
      expect(summary.totals.gross_expense).toBe('0');
    });
  });

  describe('getNetWorthBreakdown', () => {
    beforeEach(() => {
      fixture.addAccount({
        name: 'Index Fund',
        type: 'mutual_fund',
        balance: '200000000',
        lastUpdated: '2025-07-01',
      });
      fixture.addAccount({
        name: 'Gold Bars',
        type: 'gold',
        balance: '80000000',
        lastUpdated: '2025-05-01',
      });
      fixture.addAccount({
        name: 'Unit Link Policy',
        type: 'insurance_cash_value',
        balance: '40000000',
        lastUpdated: '2025-06-10',
      });
      fixture.addAccount({
        name: 'Pension Account',
        type: 'retirement',
        balance: '60000000',
        lastUpdated: '2025-06-09',
      });
      fixture.addAccount({
        name: 'US Stocks',
        type: 'stock',
        balance: '2000',
        currency: 'USD',
        lastUpdated: '2025-07-09',
      });
      fixture.addAccount({
        name: 'Credit Card',
        type: 'credit_card',
        balance: '5000000',
        lastUpdated: '2025-07-09',
      });
      fixture.addAccount({
        name: 'Closed Fund',
        type: 'mutual_fund',
        balance: '999',
        status: 'closed',
        lastUpdated: '2024-01-01',
      });
    });

    test('groups assets by class, keeps gold, insurance and retirement apart, and nets debt', async () => {
      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      const byClass = Object.fromEntries(
        breakdown.by_asset_class.map((entry) => [entry.asset_class, entry.total])
      );
      // USD at the latest spot rate, 16,200: 1,000.50 -> 16,208,100 and 2,000 -> 32,400,000
      expect(byClass).toEqual({
        cash: '66208100',
        mutual_fund: '200000000',
        stock: '32400000',
        gold: '80000000',
        insurance_cash_value: '40000000',
        retirement: '60000000',
      });
      expect(breakdown).toMatchObject({
        as_of: '2025-07-10',
        currency: 'IDR',
        total_assets: '478608100',
        total_debt: '5000000',
        net_worth: '473608100',
        liquid_cash: '66208100',
        investable: '312400000',
        missing_fx: [],
      });
    });

    test('carries the investment asset class performance, and the FIRE summary the same rows', async () => {
      const expected = (await new AccountCashflowService(fixture.memory.db).getPerformance(ws, NOW))
        .asset_classes;

      const breakdown = await service.getNetWorthBreakdown(ws, NOW);
      const summary = await service.getFireSummary(ws, {}, NOW);

      expect(expected.map((row) => [row.asset_class, row.xirr_status])).toContainEqual([
        'mutual_fund',
        'flows_not_recorded',
      ]);
      expect(breakdown.investment_performance).toEqual(expected);
      expect(summary.investment_performance).toEqual(expected);
    });

    test('leaves investment performance out when a caller does not need it', async () => {
      const options = { investmentPerformance: false };

      const breakdown = await service.getNetWorthBreakdown(ws, NOW, options);
      const summary = await service.getFireSummary(ws, {}, NOW, options);

      expect(breakdown.investment_performance).toEqual([]);
      expect(summary.investment_performance).toEqual([]);
      expect(breakdown.total_assets).toBe(
        (await service.getNetWorthBreakdown(ws, NOW)).total_assets
      );
    });

    test('splits exposure by currency in native and converted amounts', async () => {
      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      expect(breakdown.by_currency).toEqual([
        {
          currency: 'IDR',
          assets: '430000000',
          debt: '5000000',
          assets_converted: '430000000',
          debt_converted: '5000000',
          pct_of_assets: '89.84',
        },
        {
          currency: 'USD',
          assets: '3000.5',
          debt: '0',
          assets_converted: '48608100',
          debt_converted: '0',
          pct_of_assets: '10.16',
        },
      ]);
      expect(breakdown.fx_rates).toEqual([
        {
          base_currency: 'USD',
          quote_currency: 'IDR',
          rate: '16200',
          source: 'spot',
          source_month: '2025-06',
        },
      ]);
    });

    test('measures staleness in the workspace calendar, not in UTC', async () => {
      await new WorkspaceMetaService(fixture.memory.db).setTimezone(ws, 'Asia/Jakarta');
      const morning = fixture.addAccount({ name: 'Morning Update', type: 'cash', balance: '1' });
      const evening = fixture.addAccount({ name: 'Evening Update', type: 'cash', balance: '1' });
      const setUpdated = (id: string, instant: string) =>
        fixture.memory.db
          .update(schema.accounts)
          .set({ last_updated: new Date(instant) })
          .where(eq(schema.accounts.id, id))
          .run();
      // 01:00 on 2 March in Jakarta, which is still 1 March in UTC
      setUpdated(morning, '2024-03-01T18:00:00Z');
      // 23:00 on 1 March in Jakarta
      setUpdated(evening, '2024-03-01T16:00:00Z');

      // 17:00 on 1 April in Jakarta: 30 days after 2 March, 31 after 1 March
      const breakdown = await service.getNetWorthBreakdown(ws, new Date('2024-04-01T10:00:00Z'));
      const byName = new Map(breakdown.stale_accounts.map((account) => [account.name, account]));

      expect(breakdown.as_of).toBe('2024-04-01');
      expect(byName.has('Morning Update')).toBe(false);
      expect(byName.get('Evening Update')).toMatchObject({
        last_updated: '2024-03-01',
        days_since_update: 31,
      });
    });

    test('flags active accounts last updated more than 30 days ago, oldest first', async () => {
      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      // 2025-06-10 is exactly 30 days before the as-of date and is not stale yet
      expect(
        breakdown.stale_accounts.map((account) => [account.name, account.days_since_update])
      ).toEqual([
        ['Gold Bars', 70],
        ['Pension Account', 31],
      ]);
      expect(breakdown.stale_threshold_days).toBe(30);
      expect(breakdown.stale_accounts[0]).toMatchObject({
        asset_class: 'gold',
        balance: '80000000',
        last_updated: '2025-05-01',
      });
    });

    test('names a currency it cannot convert and leaves it out of the totals', async () => {
      fixture.memory.raw.run('DELETE FROM exchange_rates');
      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      expect(breakdown.missing_fx).toEqual(['USD']);
      expect(breakdown.total_assets).toBe('430000000');
      expect(breakdown.by_currency[1]).toMatchObject({
        currency: 'USD',
        assets: '3000.5',
        assets_converted: null,
      });
    });

    test('uses the workspace default rate when no rate is stored', async () => {
      fixture.memory.raw.run('DELETE FROM exchange_rates');
      await new FireSettingsService(fixture.memory.db).update(ws, { default_fx_rate: '15000' });

      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      expect(breakdown.missing_fx).toEqual([]);
      expect(breakdown.fx_rates[0]).toMatchObject({ rate: '15000', source: 'default' });
      expect(breakdown.by_currency[1]?.assets_converted).toBe('45007500');
    });

    test('an account edited from other to gold moves to the gold class and keeps its data', async () => {
      const metal = fixture.addAccount({
        name: 'Precious Metal',
        type: 'other',
        balance: '25000000',
        lastUpdated: '2025-07-01',
      });
      const classTotal = async (assetClass: string) =>
        (await service.getNetWorthBreakdown(ws, NOW)).by_asset_class.find(
          (entry) => entry.asset_class === assetClass
        )?.total;
      expect(await classTotal('other')).toBe('25000000');
      expect(await classTotal('gold')).toBe('80000000');

      const updated = await new AccountService(fixture.memory.db).update(metal, ws, {
        type: 'gold',
      });

      expect(updated).toMatchObject({
        type: 'gold',
        account_class: 'non_liquid',
        balance: '25000000',
        category_id: null,
      });
      expect(await classTotal('other')).toBeUndefined();
      expect(await classTotal('gold')).toBe('105000000');
    });

    test('class and currency amounts add up to total assets after rounding', async () => {
      const other = createFinanceFixture('ws-rounding', fixture.memory);
      await new ExchangeRateService(fixture.memory.db).upsertMany(other.workspaceId, other.userId, [
        { base_currency: 'USD', quote_currency: 'IDR', month: '2025-06', rate: '16200.4' },
      ]);
      other.addAccount({ name: 'Rupiah', type: 'cash', balance: '10' });
      for (const type of ['cash', 'stock', 'gold'] as const) {
        other.addAccount({ name: `USD ${type}`, type, balance: '1.00', currency: 'USD' });
      }

      const breakdown = await service.getNetWorthBreakdown(other.workspaceId, NOW);

      // 10 + 3 * 16,200.4 = 48,611.2. One by one the classes round to 16,210 + 16,200 + 16,200,
      // one short of the total, so the largest takes it
      expect(breakdown.total_assets).toBe('48611');
      expect(breakdown.by_asset_class.map((entry) => entry.total)).toEqual([
        '16211',
        '16200',
        '16200',
      ]);
      expect(breakdown.by_currency.map((entry) => entry.assets_converted)).toEqual(['10', '48601']);
    });

    test('matches the committed response schema and stays inside the workspace', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      other.addAccount({ name: 'Other Cash', type: 'cash', balance: '123456789' });

      const breakdown = await service.getNetWorthBreakdown(ws, NOW);

      expect(parse(netWorthBreakdownResponseSchema, breakdown)).toEqual(breakdown);
      expect(breakdown.total_assets).toBe('478608100');
      expect((await service.getNetWorthBreakdown(other.workspaceId, NOW)).total_assets).toBe(
        '123456789'
      );
    });
  });

  describe('getFireSummary', () => {
    function addInstallment(input: {
      id: string;
      name: string;
      categoryId: string;
      amount: string;
      total: number;
      startingAt?: number;
      startDate?: string;
      currency?: 'IDR' | 'USD';
      status?: 'active' | 'completed';
      confirmed?: number;
    }) {
      fixture.memory.db
        .insert(schema.recurringTemplates)
        .values({
          id: input.id,
          workspace_id: ws,
          created_by_user_id: fixture.userId,
          name: input.name,
          type: 'expense',
          amount: input.amount,
          currency: input.currency ?? 'IDR',
          category_id: input.categoryId,
          account_id: checking,
          day_of_month: 5,
          start_date: input.startDate ?? '2025-01-05',
          total_occurrences: input.total,
          is_installment: true,
          starting_occurrence_number: input.startingAt ?? 1,
          status: input.status ?? 'active',
        })
        .run();
      const first = input.startingAt ?? 1;
      for (let i = 0; i < (input.confirmed ?? 0); i++) {
        fixture.memory.db
          .insert(schema.recurringOccurrences)
          .values({
            id: `${input.id}-occ-${i}`,
            template_id: input.id,
            workspace_id: ws,
            due_date: '2025-01-05',
            occurrence_number: first + i,
            status: 'confirmed',
          })
          .run();
      }
    }

    test('defaults to the 12 full months before the current workspace month', async () => {
      const summary = await service.getFireSummary(ws, {}, NOW);

      expect(summary.range).toEqual({
        start_date: '2024-07-01',
        end_date: '2025-06-30',
        months: 12,
      });
      expect(summary.monthly).toHaveLength(12);
      expect(summary.as_of).toBe('2025-07-10');
    });

    test('rejects a request with only one of the two dates', async () => {
      await expect(service.getFireSummary(ws, { start_date: '2025-01-01' }, NOW)).rejects.toThrow(
        'Send both start_date and end_date, or neither'
      );
    });

    test('builds KPIs from burn in the range and balances at spot', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const dividends = fixture.addCategory({
        name: 'Dividends',
        type: 'income',
        income_source_type: 'passive',
      });
      const interest = fixture.addCategory({
        name: 'Interest',
        type: 'income',
        income_source_type: 'passive',
      });
      const rent = fixture.addCategory({ name: 'Rent', intent: 'fixed_obligation' });
      const dining = fixture.addCategory({ name: 'Dining' });
      const workTravel = fixture.addCategory({ name: 'Work Travel', intent: 'pass_through' });
      for (const month of ['01', '02', '03']) {
        const add = (type: 'income' | 'expense', amount: string, categoryId: string) =>
          fixture.addTransaction({
            type,
            amount,
            date: `2025-${month}-15`,
            accountId: checking,
            categoryId,
          });
        add('income', '30000000', salary);
        add('income', '500000', interest);
        add('expense', '8000000', rent);
        add('expense', '4000000', dining);
        add('expense', '1000000', workTravel);
      }
      fixture.addTransaction({
        type: 'income',
        amount: '50',
        currency: 'USD',
        date: '2025-02-20',
        accountId: usdSavings,
        categoryId: dividends,
      });

      const summary = await service.getFireSummary(ws, Q1, NOW);

      // Passive: 3 * 500,000 IDR interest + 50 USD dividends at February's 16,500
      expect(summary.kpis).toMatchObject({
        true_monthly_burn: '12000000',
        annualized_burn: '144000000',
        passive_income_total: '2325000',
        passive_coverage_pct: '6.46',
        liquid_cash: '66208100',
        net_worth_spot: '66208100',
        invested_plus_gold: '0',
        liquid_runway_months: '5.5',
        emergency_fund_target: '144000000',
        excess_cash_above_ef: '0',
        fire_number_primary: '3600000000',
      });
      // Income 92,325,000 against net burn 36,000,000
      expect(summary.kpis.true_savings_rate_pct).toBe('61.01');
      expect(summary.kpis.annual_surplus).toBe('225300000');
      expect(summary.categories.map((category) => [category.name, category.tag])).toEqual([
        ['Rent', 'fixed'],
        ['Dining', 'flexible'],
        ['Work Travel', 'pass_through'],
      ]);
      expect(summary.allocation.by_asset_class).toEqual([
        { asset_class: 'cash', amount: '66208100', pct: '100.00' },
      ]);
      expect(summary.allocation.by_currency.map((entry) => entry.pct)).toEqual(['75.52', '24.48']);
    });

    test('lists active installments with what remains and the burn their end frees', async () => {
      const carLoan = fixture.addCategory({ name: 'Car Loan', intent: 'fixed_obligation' });
      const laptop = fixture.addCategory({ name: 'Work Laptop', intent: 'pass_through' });
      addInstallment({
        id: 'car',
        name: 'Car Installment',
        categoryId: carLoan,
        amount: '4500000',
        total: 36,
        startingAt: 25,
        confirmed: 6,
      });
      addInstallment({
        id: 'phone',
        name: 'Phone Installment',
        categoryId: carLoan,
        amount: '50',
        currency: 'USD',
        total: 6,
        startDate: '2025-04-05',
        confirmed: 3,
      });
      addInstallment({
        id: 'laptop',
        name: 'Laptop',
        categoryId: laptop,
        amount: '2000000',
        total: 24,
      });
      addInstallment({
        id: 'paid',
        name: 'Paid Off',
        categoryId: carLoan,
        amount: '1',
        total: 3,
        confirmed: 3,
      });
      addInstallment({
        id: 'done',
        name: 'Completed',
        categoryId: carLoan,
        amount: '1',
        total: 9,
        status: 'completed',
      });

      const { installment_rolloffs: rolloffs } = await service.getFireSummary(ws, Q1, NOW);

      expect(rolloffs.map((rolloff) => rolloff.name)).toEqual([
        'Phone Installment',
        'Car Installment',
        'Laptop',
      ]);
      expect(rolloffs[1]).toMatchObject({
        template_id: 'car',
        category_name: 'Car Loan',
        total_occurrences: 36,
        // Payments 25 to 31 were due by 10 July; six of them were confirmed
        completed_occurrences: 31,
        skipped_occurrences: 0,
        remaining_occurrences: 5,
        end_date: '2025-12-05',
        monthly_amount: '4500000',
        freed_annual_burn: '54000000',
        counts_toward_burn: true,
      });
      // 50 USD at the latest spot rate of 16,200
      expect(rolloffs[0]).toMatchObject({
        currency: 'USD',
        amount: '50',
        completed_occurrences: 4,
        remaining_occurrences: 2,
        end_date: '2025-09-05',
        monthly_amount: '810000',
        freed_annual_burn: '9720000',
      });
      expect(rolloffs[2]?.counts_toward_burn).toBe(false);
    });

    test('totals installments in net burn apart from those outside it', async () => {
      const carLoan = fixture.addCategory({ name: 'Car Loan', intent: 'fixed_obligation' });
      const laptop = fixture.addCategory({ name: 'Work Laptop', intent: 'pass_through' });
      const pension = fixture.addCategory({ name: 'Pension Plan', intent: 'forced_savings' });
      addInstallment({ id: 'car', name: 'Car', categoryId: carLoan, amount: '4500000', total: 36 });
      addInstallment({
        id: 'phone',
        name: 'Phone',
        categoryId: carLoan,
        amount: '50.25',
        currency: 'USD',
        total: 24,
      });
      addInstallment({ id: 'sgd', name: 'No Rate', categoryId: carLoan, amount: '9', total: 24 });
      fixture.memory.db
        .update(schema.recurringTemplates)
        .set({ currency: 'SGD' })
        .where(eq(schema.recurringTemplates.id, 'sgd'))
        .run();
      addInstallment({
        id: 'laptop',
        name: 'Laptop',
        categoryId: laptop,
        amount: '2000000',
        total: 24,
      });
      addInstallment({
        id: 'plan',
        name: 'Plan',
        categoryId: pension,
        amount: '750000.50',
        total: 24,
      });

      const { installment_totals: totals } = await service.getFireSummary(ws, Q1, NOW);

      // 50.25 USD at 16,200 is 814,050; the SGD one has no rate, so it is counted but not summed
      expect(totals).toEqual({
        in_burn: {
          count: 3,
          monthly_amount: '5314050',
          freed_annual_burn: '63768600',
          unconverted: 1,
        },
        outside_burn: { count: 2, monthly_amount: '2750001', unconverted: 0 },
      });
    });

    test('counts an installment down by date when nobody confirmed its occurrences', async () => {
      const carLoan = fixture.addCategory({ name: 'Car Loan', intent: 'fixed_obligation' });
      // Backfilled history: no occurrence was ever confirmed
      addInstallment({
        id: 'running',
        name: 'Still Running',
        categoryId: carLoan,
        amount: '1000000',
        total: 12,
        startDate: '2025-03-05',
      });
      addInstallment({
        id: 'ran-out',
        name: 'Schedule Ended',
        categoryId: carLoan,
        amount: '1000000',
        total: 6,
        startDate: '2024-11-05',
      });

      const { installment_rolloffs: rolloffs, as_of: asOf } = await service.getFireSummary(
        ws,
        Q1,
        NOW
      );

      // March to July are due by 10 July; the schedule that ended in April is no longer listed
      expect(rolloffs).toHaveLength(1);
      expect(rolloffs[0]).toMatchObject({
        name: 'Still Running',
        completed_occurrences: 5,
        skipped_occurrences: 0,
        remaining_occurrences: 7,
        end_date: '2026-02-05',
      });
      expect(rolloffs.every((rolloff) => rolloff.end_date > asOf)).toBe(true);
    });

    test('averages start at the first month with records, in the summary and the projection', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const rent = fixture.addCategory({ name: 'Rent', intent: 'fixed_obligation' });
      // A workspace whose records begin in March: January and February are not zero-spend months
      for (const month of ['2025-03', '2025-05']) {
        fixture.addTransaction({
          type: 'income',
          amount: '20000000',
          date: `${month}-25`,
          accountId: checking,
          categoryId: salary,
        });
        fixture.addTransaction({
          type: 'expense',
          amount: '9000000',
          date: `${month}-02`,
          accountId: checking,
          categoryId: rent,
        });
      }
      const range = { start_date: '2025-01-01', end_date: '2025-06-30' };

      const summary = await service.getFireSummary(ws, range, NOW);

      // March to June is four months, the quiet April and June included: 18,000,000 / 4
      expect(summary).toMatchObject({
        range: { months: 6 },
        months_averaged: 4,
        first_active_month: '2025-03',
      });
      expect(summary.kpis).toMatchObject({
        true_monthly_burn: '4500000',
        annualized_burn: '54000000',
        annual_surplus: '66000000',
        fire_number_primary: '1350000000',
      });
      expect(summary.categories[0]).toMatchObject({ name: 'Rent', monthly_average: '4500000' });

      const projection = await service.getFireProjection(
        ws,
        { ...range, real_return_pct: '5.0' },
        NOW
      );
      expect(projection.years[1]?.contribution).toBe('66000000');
      expect(projection.years[0]?.target_primary).toBe('1350000000');

      const empty = await service.getFireSummary(
        ws,
        { start_date: '2024-01-01', end_date: '2024-03-31' },
        NOW
      );
      expect(empty).toMatchObject({ months_averaged: 0, first_active_month: null });
      expect(empty.kpis).toMatchObject({ true_monthly_burn: '0', liquid_runway_months: null });
    });

    test('a stored installment with an absurd count cannot break the report or the projection', async () => {
      const carLoan = fixture.addCategory({ name: 'Car Loan', intent: 'fixed_obligation' });
      // Rows like these predate the cap on total_occurrences
      for (const [id, total] of [
        ['huge', 200_000],
        ['huger', 5_000_000],
        ['past-32-bits', 2_147_483_648],
      ] as const) {
        addInstallment({ id, name: id, categoryId: carLoan, amount: '1000000', total });
      }

      const summary = await service.getFireSummary(ws, Q1, NOW);
      expect(summary.installment_rolloffs).toHaveLength(3);
      for (const rolloff of summary.installment_rolloffs) {
        expect(rolloff.end_date).toMatch(/^9999-\d{2}-\d{2}$/);
      }
      expect(() => parse(fireSummaryResponseSchema, summary)).not.toThrow();

      const projection = await service.getFireProjection(
        ws,
        { ...Q1, real_return_pct: '5.0', redirect_rolloffs: 'true' },
        NOW
      );
      expect(projection.years.length).toBeGreaterThan(1);
      expect(projection.years.every((year) => /^-?\d+$/.test(year.portfolio))).toBe(true);
    });

    test('carries the workspace settings and matches the committed response schema', async () => {
      await new FireSettingsService(fixture.memory.db).update(ws, {
        birth_year: 1990,
        target_fire_age: 50,
      });

      const summary = await service.getFireSummary(ws, Q1, NOW);

      expect(summary.settings).toMatchObject({ birth_year: 1990, target_fire_age: 50 });
      expect(summary.secondary_currency).toBe('USD');
      expect(parse(fireSummaryResponseSchema, summary)).toEqual(summary);
    });
  });

  describe('getNextDeposit', () => {
    const TARGETS = { stock: 25, bond: 25, mutual_fund: 25, gold: 25 };
    const setTargets = (workspaceId = ws) =>
      new FireSettingsService(fixture.memory.db).update(workspaceId, { target_mix: TARGETS });

    beforeEach(() => {
      const add = (name: string, type: AccountType, balance: string, lastUpdated: string) =>
        fixture.addAccount({ name, type, balance, lastUpdated });
      add('Bond Fund', 'bond', '6000000', '2025-07-01');
      add('Gold Bars', 'gold', '2000000', '2025-05-01');
      add('Coins', 'crypto', '90000000', '2025-05-01');
      add('Pension', 'retirement', '90000000', '2025-05-01');
      add('Policy', 'insurance_cash_value', '90000000', '2025-05-01');
      add('Commodities', 'other', '90000000', '2025-05-01');
      add('Loan', 'loan', '90000000', '2025-05-01');
      fixture.addAccount({
        name: 'US Stocks',
        type: 'stock',
        balance: '100',
        currency: 'USD',
        lastUpdated: '2025-05-01',
      });
    });

    test('counts only the four classes, in the workspace currency', async () => {
      await setTargets();
      const result = await service.getNextDeposit(ws, { deposit: '2380000' }, NOW);

      expect(parse(nextDepositResponseSchema, result)).toEqual(result);
      expect(result).toMatchObject({
        currency: 'IDR',
        counted_total: '9620000',
        stale_account_count: 2,
        missing_fx: [],
      });
      expect(result.classes.map((row) => [row.asset_class, row.balance])).toEqual([
        ['stock', '1620000'],
        ['bond', '6000000'],
        ['mutual_fund', '0'],
        ['gold', '2000000'],
      ]);
      expect(result.classes.map((row) => row.deposit_share)).toEqual([
        '610000',
        '0',
        '1330000',
        '440000',
      ]);
    });

    test('leaves out an account without a rate, from the total and the old balances', async () => {
      fixture.memory.raw.run('DELETE FROM exchange_rates');
      const result = await service.getNextDeposit(ws, {}, NOW);

      expect(result).toMatchObject({
        counted_total: '8000000',
        stale_account_count: 1,
        missing_fx: [{ currency: 'USD', account_count: 1 }],
      });
    });

    test('reports no split until targets are set', async () => {
      const result = await service.getNextDeposit(ws, { deposit: '1000' }, NOW);

      expect(result.target_mix).toBeNull();
      expect(result.classes.every((row) => row.deposit_share === null)).toBe(true);
    });

    test('starts from the saved Forecast top-up, and from 0 when none was saved', async () => {
      const depositOf = async (request = {}) =>
        (await service.getNextDeposit(ws, request, NOW)).deposit;
      expect(await depositOf()).toBe('0');

      const meta = new WorkspaceMetaService(fixture.memory.db);
      await meta.setForecastMonthlyTopup(ws, 7_500_000);
      expect(await depositOf()).toBe('7500000');
      expect(await depositOf({ deposit: '0' })).toBe('0');
      expect(await meta.getForecastMonthlyTopup(ws)).toBe(7_500_000);
    });

    test('keeps balances and targets inside their workspace', async () => {
      const other = createFinanceFixture('ws-neighbour', fixture.memory);
      await setTargets(other.workspaceId);

      expect((await service.getNextDeposit(ws, {}, NOW)).target_mix).toBeNull();
      expect(await service.getNextDeposit(other.workspaceId, {}, NOW)).toMatchObject({
        target_mix: TARGETS,
        counted_total: '0',
      });
    });
  });
});
