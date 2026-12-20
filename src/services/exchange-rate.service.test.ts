import { beforeEach, describe, expect, test } from 'bun:test';
import { countRows } from '@/db/test-helpers/memory-db';
import { resetCacheManager } from '@/lib/cache';
import type { ExchangeRateInput } from '@/lib/contracts/fire-analytics';
import { ExchangeRateService } from './exchange-rate.service';
import { FireSettingsService } from './fire-settings.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const usdIdr = (month: string, rate: string) => ({
  base_currency: 'USD' as const,
  quote_currency: 'IDR' as const,
  month,
  rate,
});

describe('ExchangeRateService', () => {
  let fixture: FinanceFixture;
  let service: ExchangeRateService;
  let ws: string;
  let user: string;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new ExchangeRateService(fixture.memory.db);
    ws = fixture.workspaceId;
    user = fixture.userId;
  });

  describe('upsert', () => {
    test('stores one rate per pair and month and replaces it on a second write', async () => {
      const first = await service.upsert(ws, user, usdIdr('2025-01', '16000'));
      const second = await service.upsert(ws, user, usdIdr('2025-01', '16250.5'));

      expect(second.id).toBe(first.id);
      expect(second.rate).toBe('16250.5');
      expect(countRows(fixture.memory.raw, 'exchange_rates')).toBe(1);
    });

    test('the database itself refuses a second row for the same pair and month', () => {
      const insert = () =>
        fixture.memory.raw.run(
          `INSERT INTO exchange_rates (id, workspace_id, base_currency, quote_currency, month, rate, created_at, updated_at)
           VALUES (hex(randomblob(8)), ?, 'USD', 'IDR', '2025-01', '16000', 0, 0)`,
          [ws]
        );
      insert();
      expect(insert).toThrow(/UNIQUE constraint failed/);
    });

    test('imports a history in one call', async () => {
      const saved = await service.upsertMany(ws, user, [
        usdIdr('2024-11', '15800'),
        usdIdr('2024-12', '16100'),
        usdIdr('2025-01', '16250'),
      ]);
      expect(saved.map((rate) => rate.month)).toEqual(['2024-11', '2024-12', '2025-01']);
    });

    test('writes nothing when one row of a batch fails in the database', async () => {
      fixture.memory.raw.run(`
        CREATE TRIGGER reject_march BEFORE INSERT ON exchange_rates
        WHEN NEW.month = '2025-03'
        BEGIN SELECT RAISE(ABORT, 'march rejected'); END;
      `);

      const batch = service.upsertMany(ws, user, [
        usdIdr('2025-01', '16000'),
        usdIdr('2025-02', '16100'),
        usdIdr('2025-03', '16200'),
      ]);

      await expect(batch).rejects.toThrow('march rejected');
      expect(countRows(fixture.memory.raw, 'exchange_rates')).toBe(0);
    });

    const rejected: Array<[string, ExchangeRateInput]> = [
      ['a zero rate', usdIdr('2025-01', '0')],
      ['a negative rate', usdIdr('2025-01', '-16000')],
      ['more than 6 decimals', usdIdr('2025-01', '16000.1234567')],
      ['exponent notation', usdIdr('2025-01', '1.6e4')],
      ['a malformed month', usdIdr('2025-13', '16000')],
      [
        'the same currency on both sides',
        { ...usdIdr('2025-01', '16000'), quote_currency: 'USD' as const },
      ],
    ];
    for (const [label, rate] of rejected) {
      test(`rejects ${label}`, async () => {
        await expect(service.upsert(ws, user, rate)).rejects.toBeInstanceOf(ServiceError);
        expect(countRows(fixture.memory.raw, 'exchange_rates')).toBe(0);
      });
    }

    test('rejects the same pair and month twice in one request', async () => {
      const batch = service.upsertMany(ws, user, [
        usdIdr('2025-01', '16000'),
        usdIdr('2025-01', '16100'),
      ]);
      await expect(batch).rejects.toThrow('appears more than once');
    });
  });

  describe('rate lookups', () => {
    beforeEach(async () => {
      await service.upsertMany(ws, user, [
        usdIdr('2025-01', '16000'),
        usdIdr('2025-02', '16400'),
        usdIdr('2025-04', '16200'),
      ]);
    });

    test('getRateForMonth returns the stored month', async () => {
      const rate = await service.getRateForMonth(ws, 'USD', 'IDR', '2025-02');
      expect(rate?.rate.toFixed()).toBe('16400');
      expect(rate?.source).toBe('spot');
    });

    test('a missing month uses the closest earlier one', async () => {
      const rate = await service.getRateForMonth(ws, 'USD', 'IDR', '2025-03');
      expect(rate?.rate.toFixed()).toBe('16400');
      expect(rate?.source).toBe('previous_month');
    });

    test('a month before any stored rate uses the first stored month', async () => {
      const rate = await service.getRateForMonth(ws, 'USD', 'IDR', '2024-06');
      expect(rate?.rate.toFixed()).toBe('16000');
      expect(rate?.source).toBe('next_month');
    });

    test('the same currency on both sides is always 1', async () => {
      const rate = await service.getRateForMonth(ws, 'IDR', 'IDR', '2025-02');
      expect(rate?.rate.toFixed()).toBe('1');
      expect(rate?.source).toBe('identity');
    });

    test('the reverse pair is derived from the stored one', async () => {
      const converted = await service.convert(ws, {
        amount: '8000000',
        from: 'IDR',
        to: 'USD',
        month: '2025-01',
      });
      expect(converted.amount).toBe('500');
    });

    test('getLatestRate returns the newest month, or the newest at an as-of month', async () => {
      expect((await service.getLatestRate(ws, 'USD', 'IDR'))?.source_month).toBe('2025-04');
      expect((await service.getLatestRate(ws, 'USD', 'IDR', '2025-03'))?.source_month).toBe(
        '2025-02'
      );
    });

    test('getMedianRate takes the median of the stored months in the window', async () => {
      const median = await service.getMedianRate(ws, 'USD', 'IDR', '2025-04');
      expect(median?.rate.toFixed()).toBe('16200');
      expect(median?.months_used).toBe(3);
    });

    test('convert rounds to whole rupiah and to US cents', async () => {
      const toIdr = await service.convert(ws, {
        amount: '99.99',
        from: 'USD',
        to: 'IDR',
        month: '2025-02',
      });
      expect(toIdr).toEqual({ amount: '1639836', rate: '16400', source: 'spot' });

      const toUsd = await service.convert(ws, {
        amount: '1000000',
        from: 'IDR',
        to: 'USD',
        month: '2025-02',
      });
      expect(toUsd.amount).toBe('60.98');
    });

    test('list returns rates newest first with a latest and median per pair', async () => {
      const listed = await service.list(ws);
      expect(listed.rates.map((rate) => rate.month)).toEqual(['2025-04', '2025-02', '2025-01']);
      expect(listed.pairs).toEqual([
        {
          base_currency: 'USD',
          quote_currency: 'IDR',
          latest: { month: '2025-04', rate: '16200' },
          median_12m: { rate: '16200', end_month: '2025-04', months_used: 3, source: 'median' },
        },
      ]);
      expect(listed.default_fx_rate).toBeNull();
    });

    test('list filters by month range', async () => {
      const listed = await service.list(ws, { start_month: '2025-02', end_month: '2025-03' });
      expect(listed.rates.map((rate) => rate.month)).toEqual(['2025-02']);
    });
  });

  describe('workspace default rate', () => {
    test('is used only when no rate is stored for the pair', async () => {
      await new FireSettingsService(fixture.memory.db).update(ws, { default_fx_rate: '15500' });

      const fallback = await service.getRateForMonth(ws, 'USD', 'IDR', '2025-03');
      expect(fallback?.rate.toFixed()).toBe('15500');
      expect(fallback?.source).toBe('default');
      expect((await service.getMedianRate(ws, 'USD', 'IDR', '2025-03'))?.source).toBe('default');
      expect((await service.getLatestRate(ws, 'USD', 'IDR'))?.source).toBe('default');

      await service.upsert(ws, user, usdIdr('2025-01', '16000'));
      const stored = await service.getRateForMonth(ws, 'USD', 'IDR', '2025-03');
      expect(stored?.rate.toFixed()).toBe('16000');
      expect(stored?.source).toBe('previous_month');
    });

    test('applies in reverse for primary to secondary', async () => {
      await new FireSettingsService(fixture.memory.db).update(ws, { default_fx_rate: '16000' });
      const converted = await service.convert(ws, {
        amount: '1600000',
        from: 'IDR',
        to: 'USD',
        month: '2025-03',
      });
      expect(converted).toMatchObject({ amount: '100', source: 'default' });
    });

    test('does not apply to a currency that is not the workspace secondary', async () => {
      await new FireSettingsService(fixture.memory.db).update(ws, { default_fx_rate: '15500' });
      expect(await service.getRateForMonth(ws, 'SGD', 'IDR', '2025-03')).toBeNull();
    });

    test('convert fails with a 404 when there is no rate and no default', async () => {
      const attempt = service.convert(ws, {
        amount: '1',
        from: 'USD',
        to: 'IDR',
        month: '2025-01',
      });
      await expect(attempt).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    });
  });

  describe('workspace isolation', () => {
    test('one workspace never reads, converts with or deletes another workspace rates', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      const mine = await service.upsert(ws, user, usdIdr('2025-01', '16000'));

      expect((await service.list(other.workspaceId)).rates).toEqual([]);
      expect(await service.getRateForMonth(other.workspaceId, 'USD', 'IDR', '2025-01')).toBeNull();
      expect((await service.getConverter(other.workspaceId)).rateFor('USD', '2025-01')).toBeNull();
      expect(await service.delete(other.workspaceId, mine.id)).toBe(false);
      expect(countRows(fixture.memory.raw, 'exchange_rates')).toBe(1);

      await service.upsert(other.workspaceId, other.userId, usdIdr('2025-01', '17000'));
      expect((await service.getRateForMonth(ws, 'USD', 'IDR', '2025-01'))?.rate.toFixed()).toBe(
        '16000'
      );
      expect(await service.delete(ws, mine.id)).toBe(true);
    });
  });
});
