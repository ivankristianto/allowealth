import { beforeEach, describe, expect, test } from 'bun:test';
import { parse } from 'valibot';
import { resetCacheManager } from '@/lib/cache';
import { safeToSpendResponseSchema } from '@/lib/contracts/fire-analytics';
import { ExchangeRateService } from './exchange-rate.service';
import { ServiceError } from './service-errors';
import { SinkingFundService } from './sinking-fund.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const NOW = new Date('2025-06-15T03:00:00Z');

describe('SinkingFundService', () => {
  let fixture: FinanceFixture;
  let service: SinkingFundService;
  let ws: string;
  let user: string;
  let checking: string;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new SinkingFundService(fixture.memory.db);
    ws = fixture.workspaceId;
    user = fixture.userId;
    checking = fixture.addAccount({ name: 'Checking', type: 'bank_account', balance: '50000000' });
  });

  const schoolFees = (overrides = {}) => ({
    name: 'School Fees',
    target_amount: '12000000',
    monthly_allocation: '1000000',
    currency: 'IDR' as const,
    start_month: '2025-01',
    ...overrides,
  });

  test('a new fund reserves one allocation per month since its start month', async () => {
    const fund = await service.create(ws, user, schoolFees(), NOW);

    expect(fund).toMatchObject({
      name: 'School Fees',
      reserved_amount: '6000000',
      spent_amount: '0',
      pct_funded: '50.00',
      is_active: true,
    });
  });

  test('the start month defaults to the current workspace month', async () => {
    const fund = await service.create(ws, user, schoolFees({ start_month: undefined }), NOW);
    expect(fund.start_month).toBe('2025-06');
    expect(fund.reserved_amount).toBe('1000000');
  });

  test('spend in the linked category since the start month releases the reserve', async () => {
    const education = fixture.addCategory({ name: 'Education' });
    const add = (date: string, amount: string, currency: 'IDR' | 'USD' = 'IDR') =>
      fixture.addTransaction({
        type: 'expense',
        amount,
        date,
        accountId: checking,
        categoryId: education,
        currency,
      });
    add('2024-12-20', '9000000');
    add('2025-03-10', '2500000');
    add('2025-04-10', '99', 'USD');

    const fund = await service.create(ws, user, schoolFees({ linked_category_id: education }), NOW);

    expect(fund.spent_amount).toBe('2500000');
    expect(fund.reserved_amount).toBe('3500000');
  });

  test('safe to spend is liquid cash minus active reserves, per currency and converted', async () => {
    fixture.addAccount({ name: 'USD Cash', type: 'cash', balance: '500', currency: 'USD' });
    fixture.addAccount({ name: 'Index Fund', type: 'mutual_fund', balance: '900000000' });
    fixture.addAccount({ name: 'Credit Card', type: 'credit_card', balance: '7000000' });
    await new ExchangeRateService(fixture.memory.db).upsert(ws, user, {
      base_currency: 'USD',
      quote_currency: 'IDR',
      month: '2025-05',
      rate: '16000',
    });
    await service.create(ws, user, schoolFees(), NOW);
    await service.create(
      ws,
      user,
      {
        name: 'Holiday',
        target_amount: '300',
        monthly_allocation: '50',
        currency: 'USD',
        start_month: '2025-05',
      },
      NOW
    );
    const paused = await service.create(ws, user, schoolFees({ name: 'Paused' }), NOW);
    await service.update(ws, paused.id, { is_active: false }, NOW);

    const result = await service.getSafeToSpend(ws, NOW);

    expect(result.by_currency).toEqual([
      { currency: 'IDR', liquid_cash: '50000000', reserved: '6000000', safe_to_spend: '44000000' },
      { currency: 'USD', liquid_cash: '500', reserved: '100', safe_to_spend: '400' },
    ]);
    expect(result).toMatchObject({
      as_of: '2025-06-15',
      currency: 'IDR',
      liquid_cash: '58000000',
      reserved: '7600000',
      safe_to_spend: '50400000',
      missing_fx: [],
    });
    expect(result.funds.find((fund) => fund.name === 'Paused')?.reserved_amount).toBe('0');
    expect(parse(safeToSpendResponseSchema, result)).toEqual(result);
  });

  test('safe to spend goes negative when reserves exceed liquid cash', async () => {
    await service.create(
      ws,
      user,
      schoolFees({ target_amount: '900000000', monthly_allocation: '20000000' }),
      NOW
    );
    expect((await service.getSafeToSpend(ws, NOW)).safe_to_spend).toBe('-70000000');
  });

  test('update changes only the fields it is given, delete removes the fund', async () => {
    const fund = await service.create(ws, user, schoolFees(), NOW);

    const updated = await service.update(ws, fund.id, { monthly_allocation: '500000.50' }, NOW);
    expect(updated).toMatchObject({
      name: 'School Fees',
      target_amount: '12000000',
      monthly_allocation: '500000.5',
      reserved_amount: '3000003',
    });

    expect(await service.delete(ws, fund.id)).toBe(true);
    expect(await service.list(ws, NOW)).toEqual([]);
    expect(await service.delete(ws, fund.id)).toBe(false);
  });

  const rejected: Array<[string, Record<string, unknown>]> = [
    ['a negative target', { target_amount: '-1' }],
    ['a target with 3 decimals', { target_amount: '10.123' }],
    ['an empty name', { name: '' }],
    ['a currency the workspace does not use', { currency: 'SGD' }],
    ['a malformed start month', { start_month: '2025-1' }],
  ];
  for (const [label, overrides] of rejected) {
    test(`rejects ${label}`, async () => {
      await expect(
        service.create(ws, user, schoolFees(overrides) as never, NOW)
      ).rejects.toBeInstanceOf(ServiceError);
      expect(await service.list(ws, NOW)).toEqual([]);
    });
  }

  test('rejects an income category and a category from another workspace', async () => {
    const other = createFinanceFixture('ws-other', fixture.memory);
    const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
    const foreign = other.addCategory({ name: 'Foreign Spend' });

    await expect(
      service.create(ws, user, schoolFees({ linked_category_id: salary }), NOW)
    ).rejects.toThrow('expense category');
    await expect(
      service.create(ws, user, schoolFees({ linked_category_id: foreign }), NOW)
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  test('another workspace cannot read, change or delete a fund', async () => {
    const other = createFinanceFixture('ws-other', fixture.memory);
    const fund = await service.create(ws, user, schoolFees(), NOW);

    expect(await service.list(other.workspaceId, NOW)).toEqual([]);
    expect(await service.update(other.workspaceId, fund.id, { name: 'Taken' }, NOW)).toBeNull();
    expect(await service.delete(other.workspaceId, fund.id)).toBe(false);
    expect((await service.getSafeToSpend(other.workspaceId, NOW)).reserved).toBe('0');
    expect((await service.list(ws, NOW))[0]?.name).toBe('School Fees');
  });
});
