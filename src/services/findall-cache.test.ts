import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { CacheTags, getCacheManager, resetCacheManager } from '@/lib/cache';
import { AccountCategoryService } from './account-category.service';
import { AccountService } from './account.service';
import { CategoryService } from './category.service';
import {
  createMockAccount,
  createMockCategory,
  createMockDatabase,
  resetMockDatabase,
} from './test-helpers/mocks';

// The tests swap methods on the shared cache manager, so later files need a fresh one.
afterAll(() => resetCacheManager());

const workspaceId = 'workspace-1';
let mockDb: ReturnType<typeof createMockDatabase>;
let cache: ReturnType<typeof getCacheManager>;
let services: {
  account: AccountService;
  accountCategory: AccountCategoryService;
  category: CategoryService;
};

beforeEach(() => {
  resetCacheManager();
  mockDb = createMockDatabase();
  resetMockDatabase(mockDb);
  services = {
    account: new AccountService(mockDb),
    accountCategory: new AccountCategoryService(mockDb),
    category: new CategoryService(mockDb),
  };
  cache = getCacheManager();
  cache.get = mock(() => Promise.resolve(null));
  cache.set = mock(() => Promise.resolve());
  cache.invalidateByTags = mock(() => Promise.resolve());
});

function findMany(table: string) {
  return (mockDb.query as any)[table].findMany;
}

const FIND_ALL_CASES = [
  {
    name: 'AccountService',
    findAll: () => services.account.findAll(workspaceId),
    table: 'accounts',
    keyPrefix: 'cache:accounts',
    rows: () => [createMockAccount({ id: 'account-1', workspace_id: workspaceId })],
  },
  {
    name: 'AccountCategoryService',
    findAll: () => services.accountCategory.findAll(workspaceId),
    table: 'accountCategories',
    keyPrefix: 'cache:account-categories',
    rows: () => [{ id: 'acat-1', workspace_id: workspaceId, name: 'Cash', sort_order: 0 }],
  },
  {
    name: 'CategoryService',
    findAll: () => services.category.findAll(workspaceId),
    table: 'categories',
    keyPrefix: 'cache:categories',
    rows: () => [createMockCategory({ id: 'cat-1', workspace_id: workspaceId })],
  },
];

for (const { name, findAll, table, keyPrefix, rows } of FIND_ALL_CASES) {
  describe(`${name}.findAll caching`, () => {
    it('caches a miss under a workspace key and tag', async () => {
      const expected = rows();
      findMany(table).mockResolvedValue(expected);

      expect(await findAll()).toEqual(expected);

      expect(cache.set).toHaveBeenCalledTimes(1);
      const [key, , options] = (cache.set as any).mock.calls[0];
      expect(key).toContain(keyPrefix);
      expect(key).toContain(workspaceId);
      expect(options.tags).toEqual([CacheTags.workspace(workspaceId)]);
    });

    it('serves a hit without touching the database', async () => {
      const cached = rows();
      (cache.get as any).mockResolvedValue(cached);

      expect(await findAll()).toEqual(cached);
      expect(findMany(table)).not.toHaveBeenCalled();
    });
  });
}

describe('AccountService.findAll cache key and failures', () => {
  it('includes filters in the cache key', async () => {
    findMany('accounts').mockResolvedValue([]);

    await services.account.findAll(workspaceId, { type: 'bank_account', currency: 'USD' });
    await services.account.findAll(workspaceId);

    const [filteredKey] = (cache.set as any).mock.calls[0];
    const [plainKey] = (cache.set as any).mock.calls[1];
    expect(filteredKey).toContain(workspaceId);
    expect(filteredKey).not.toBe(plainKey);
  });

  it('falls back to the database when the cache read throws', async () => {
    const accounts = [createMockAccount({ id: 'account-1', workspace_id: workspaceId })];
    (cache.get as any).mockRejectedValueOnce(new Error('cache down'));
    findMany('accounts').mockResolvedValue(accounts);

    expect(await services.account.findAll(workspaceId)).toEqual(accounts);
    expect(findMany('accounts')).toHaveBeenCalledTimes(1);
  });
});

describe('AccountCategoryService cache invalidation', () => {
  it('should invalidate cache on create', async () => {
    const workspaceId = 'workspace-1';

    // Mock insert chain
    const returningMock = mock(() => Promise.resolve([{ id: 'new-1', workspace_id: workspaceId }]));
    const valuesMock = mock(() => ({ returning: returningMock }));
    (mockDb as any).insert = mock(() => ({ values: valuesMock }));

    // Mock existsByName to return false
    (mockDb.query.accountCategories as any).findFirst.mockResolvedValue(null);

    // Mock countCustom: select().from().where() returns array
    const whereMock = mock(() => Promise.resolve([{ count: 0 }]));
    const fromMock = mock(() => ({ where: whereMock }));
    (mockDb as any).select = mock(() => ({ from: fromMock }));

    await services.accountCategory.create({
      workspace_id: workspaceId,
      created_by_user_id: 'user-1',
      name: 'New Category',
      is_liability: false,
      is_system: false,
      sort_order: 0,
    });

    expect(cache.invalidateByTags).toHaveBeenCalledTimes(1);
    const tags = (cache.invalidateByTags as any).mock.calls[0][0];
    expect(tags).toEqual([CacheTags.workspace(workspaceId)]);
  });

  it('should invalidate cache on seedDefaultCategories', async () => {
    const workspaceId = 'workspace-1';

    // Mock no existing categories (idempotency guard)
    (mockDb.query.accountCategories as any).findFirst.mockResolvedValue(null);

    // Mock insert (no returning needed for seed)
    (mockDb as any).insert = mock(() => ({
      values: mock(() => Promise.resolve()),
    }));

    await services.accountCategory.seedDefaultCategories(workspaceId, 'user-1');

    expect(cache.invalidateByTags).toHaveBeenCalledTimes(1);
    const tags = (cache.invalidateByTags as any).mock.calls[0][0];
    expect(tags).toEqual([CacheTags.workspace(workspaceId)]);
  });
});

describe('CategoryService cache invalidation', () => {
  it('should invalidate cache on create', async () => {
    const workspaceId = 'workspace-1';

    // Mock insert chain
    const returningMock = mock(() =>
      Promise.resolve([createMockCategory({ id: 'new-1', workspace_id: workspaceId })])
    );
    const valuesMock = mock(() => ({ returning: returningMock }));
    (mockDb as any).insert = mock(() => ({ values: valuesMock }));

    await services.category.create({
      workspace_id: workspaceId,
      created_by_user_id: 'user-1',
      name: 'New Category',
      type: 'expense',
    });

    expect(cache.invalidateByTags).toHaveBeenCalledTimes(1);
    const tags = (cache.invalidateByTags as any).mock.calls[0][0];
    expect(tags).toEqual([CacheTags.workspace(workspaceId)]);
  });

  it('should invalidate cache on update', async () => {
    const workspaceId = 'workspace-1';
    const mockCategory = createMockCategory({ id: 'cat-1', workspace_id: workspaceId });

    (mockDb.query.categories.findFirst as any).mockResolvedValue(mockCategory);

    await services.category.update('cat-1', workspaceId, { name: 'Updated' });

    expect(cache.invalidateByTags).toHaveBeenCalledTimes(1);
    const tags = (cache.invalidateByTags as any).mock.calls[0][0];
    expect(tags).toEqual([CacheTags.workspace(workspaceId)]);
  });

  it('should invalidate cache on delete', async () => {
    const workspaceId = 'workspace-1';
    const mockCategory = createMockCategory({ id: 'cat-1', workspace_id: workspaceId });

    (mockDb.query.categories.findFirst as any).mockResolvedValue(mockCategory);

    await services.category.delete('cat-1', workspaceId);

    expect(cache.invalidateByTags).toHaveBeenCalledTimes(1);
    const tags = (cache.invalidateByTags as any).mock.calls[0][0];
    expect(tags).toEqual([CacheTags.workspace(workspaceId)]);
  });
});
