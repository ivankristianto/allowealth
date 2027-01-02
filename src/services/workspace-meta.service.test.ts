import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { withWorkspaceTimezones } from '@/lib/workspace-timezone-context';
import { WorkspaceMetaService } from './workspace-meta.service';
import { ServiceErrorCode, WorkspaceMetaServiceError } from './service-errors';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';

type ForecastWorkspaceMetaService = WorkspaceMetaService & {
  getForecastMonthlyTopup(workspaceId: string): Promise<number>;
  setForecastMonthlyTopup(workspaceId: string, value: number): Promise<void>;
  getForecastAnnualRate(workspaceId: string): Promise<number>;
  setForecastAnnualRate(workspaceId: string, value: number): Promise<void>;
};

function createMockDb(initialMeta: Record<string, string> = {}) {
  const metaStore = new Map(Object.entries(initialMeta));

  const workspaceMetaRows = () =>
    Array.from(metaStore.entries()).map(([meta_key, meta_value]) => ({
      id: `meta-${meta_key}`,
      workspace_id: 'workspace-1',
      meta_key,
      meta_value,
      created_at: new Date(),
      updated_at: new Date(),
    }));

  const db = {
    query: {
      workspaces: {
        findFirst: mock(() =>
          Promise.resolve({
            id: 'workspace-1',
            name: 'Forecast Workspace',
            created_at: new Date(),
            updated_at: new Date(),
          })
        ),
      },
      workspaceMeta: {
        findFirst: mock(() => Promise.resolve(workspaceMetaRows()[0] ?? null)),
        findMany: mock(() => Promise.resolve(workspaceMetaRows())),
      },
    },
    insert: mock(() => ({
      values: mock((row: { meta_key: string; meta_value: string }) => {
        metaStore.set(row.meta_key, row.meta_value);

        return {
          onConflictDoUpdate: mock(({ set }: { set?: { meta_value?: string } }) => {
            if (set?.meta_value !== undefined) {
              metaStore.set(row.meta_key, set.meta_value);
            }
            return Promise.resolve({});
          }),
        };
      }),
    })),
    __metaStore: metaStore,
  };

  return db;
}

describe('WorkspaceMetaService forecast settings', () => {
  beforeEach(() => {
    resetCacheManager();
  });

  it('falls back to the existing forecast defaults when no values are saved', async () => {
    const service = new WorkspaceMetaService(createMockDb() as any);

    const settings = await service.getSettings('workspace-1');

    expect(settings.forecastMonthlyTopup).toBe(5000000);
    expect(settings.forecastAnnualRate).toBe(7);
  });

  it('round-trips a saved forecast monthly top-up as a number', async () => {
    const mockDb = createMockDb();
    const service = new WorkspaceMetaService(mockDb as any) as ForecastWorkspaceMetaService;

    expect(typeof service.setForecastMonthlyTopup).toBe('function');
    expect(typeof service.getForecastMonthlyTopup).toBe('function');

    await service.setForecastMonthlyTopup('workspace-1', 7500000);

    expect(mockDb.__metaStore.get(WORKSPACE_META_KEYS.FORECAST_MONTHLY_TOPUP)).toBe('7500000');
    expect(await service.getForecastMonthlyTopup('workspace-1')).toBe(7500000);

    const settings = await service.getSettings('workspace-1');
    expect(settings.forecastMonthlyTopup).toBe(7500000);
  });

  it('round-trips a saved forecast APY as a number', async () => {
    const mockDb = createMockDb();
    const service = new WorkspaceMetaService(mockDb as any) as ForecastWorkspaceMetaService;

    expect(typeof service.setForecastAnnualRate).toBe('function');
    expect(typeof service.getForecastAnnualRate).toBe('function');

    await service.setForecastAnnualRate('workspace-1', 8.5);

    expect(mockDb.__metaStore.get(WORKSPACE_META_KEYS.FORECAST_ANNUAL_RATE)).toBe('8.5');
    expect(await service.getForecastAnnualRate('workspace-1')).toBe(8.5);

    const settings = await service.getSettings('workspace-1');
    expect(settings.forecastAnnualRate).toBe(8.5);
  });

  it('rejects invalid monthly income keys and amount strings', async () => {
    const service = new WorkspaceMetaService(createMockDb() as any);

    await expect(service.setMonthlyIncome('workspace-1', { BTC: '1000' } as any)).rejects.toThrow(
      'Monthly income must be an object keyed by supported currency codes with decimal amount strings'
    );
    await expect(
      service.setMonthlyIncome('workspace-1', { IDR: 'invalid-amount' } as any)
    ).rejects.toThrow(
      'Monthly income must be an object keyed by supported currency codes with decimal amount strings'
    );
  });

  it('filters invalid persisted monthly income entries when reading settings', async () => {
    const service = new WorkspaceMetaService(
      createMockDb({
        [WORKSPACE_META_KEYS.MONTHLY_INCOME]:
          '{"IDR":"5000000","USD":"250.50","BTC":"1000","EUR":"invalid"}',
      }) as any
    );

    const settings = await service.getSettings('workspace-1');

    expect(settings.monthlyIncome).toEqual({
      IDR: '5000000',
      USD: '250.50',
    });
  });

  it('rejects negative forecast assumption values', async () => {
    const service = new WorkspaceMetaService(createMockDb() as any) as ForecastWorkspaceMetaService;

    expect(typeof service.setForecastMonthlyTopup).toBe('function');
    expect(typeof service.setForecastAnnualRate).toBe('function');

    try {
      await service.setForecastMonthlyTopup('workspace-1', -1);
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(WorkspaceMetaServiceError);
      expect((error as WorkspaceMetaServiceError).code).toBe(ServiceErrorCode.INVALID_META_VALUE);
    }

    try {
      await service.setForecastAnnualRate('workspace-1', -0.5);
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeInstanceOf(WorkspaceMetaServiceError);
      expect((error as WorkspaceMetaServiceError).code).toBe(ServiceErrorCode.INVALID_META_VALUE);
    }
  });
});

describe('workspace calendar', () => {
  it('computes a fresh calendar day on both sides of midnight in the configured zone', async () => {
    const service = new WorkspaceMetaService(createMockDb({ timezone: 'Asia/Jakarta' }) as never);
    const before = new Date('2026-12-31T16:59:59Z');
    const after = new Date('2026-12-31T17:00:00Z');

    expect(await service.getWorkspaceToday('workspace-1', before)).toBe('2026-12-31');
    expect(await service.getWorkspaceToday('workspace-1', after)).toBe('2027-01-01');
    expect(await service.getWorkspaceDateParts('workspace-1', after)).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
  });
});

it('shares the timezone read across callers and reloads it after a save', async () => {
  const mockDb = createMockDb({ timezone: 'Asia/Jakarta' });
  const db = mockDb as never;
  const service = new WorkspaceMetaService(db);

  await withWorkspaceTimezones(async () => {
    expect(
      await Promise.all([
        service.getTimezone('workspace-1'),
        new WorkspaceMetaService(db).getTimezone('workspace-1'),
      ])
    ).toEqual(['Asia/Jakarta', 'Asia/Jakarta']);
    expect(mockDb.query.workspaceMeta.findFirst).toHaveBeenCalledTimes(1);

    await service.setTimezone('workspace-1', 'UTC');
    expect(await service.getTimezone('workspace-1')).toBe('UTC');
    expect(mockDb.query.workspaceMeta.findFirst).toHaveBeenCalledTimes(2);
  });

  await withWorkspaceTimezones(() => service.getTimezone('workspace-1'));
  expect(mockDb.query.workspaceMeta.findFirst).toHaveBeenCalledTimes(3);
});

it('loads the currency pair together and preserves the defaults for invalid stored codes', async () => {
  const db = createMockDb({ currency: 'bad', secondary_currency: 'USD' });
  const service = new WorkspaceMetaService(db as never);
  expect(await service.getWorkspaceCurrencies('workspace-1')).toEqual({
    primary: 'IDR',
    secondary: 'USD',
  });
  expect(db.query.workspaceMeta.findMany).toHaveBeenCalledTimes(1);
  expect(db.query.workspaceMeta.findFirst).not.toHaveBeenCalled();
});

it('saves hidden-decimal currencies once each and rejects unknown codes', async () => {
  const db = createMockDb();
  const service = new WorkspaceMetaService(db as never);
  expect((await service.getSettings('workspace-1')).hideDecimals).toEqual([]);

  await service.setHiddenDecimals('workspace-1', ['USD', 'IDR', 'IDR']);
  expect(db.__metaStore.get(WORKSPACE_META_KEYS.HIDE_DECIMALS)).toBe('["IDR","USD"]');
  expect(await service.getHiddenDecimals('workspace-1')).toEqual(['IDR', 'USD']);

  await expect(
    service.set('workspace-1', WORKSPACE_META_KEYS.HIDE_DECIMALS, '["XYZ"]')
  ).rejects.toThrow('Hidden decimals must be a JSON list of currency codes');
});
