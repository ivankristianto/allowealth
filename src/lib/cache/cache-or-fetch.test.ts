import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { getCacheManager, invalidateTags, resetCacheManager } from '@/lib/cache';
import { cacheOrFetch } from './cache-or-fetch';
import { setTestEnv } from '@/lib/env';

const OPTIONS = { ttl: 60, tags: ['workspace:1'] };

describe('cacheOrFetch', () => {
  beforeEach(() => {
    setTestEnv({ CACHE_DRIVER: 'memory' });
    resetCacheManager();
  });

  afterEach(() => {
    setTestEnv(null);
  });

  it('calls fetch and returns result on cache miss', async () => {
    const result = await cacheOrFetch('test:miss', OPTIONS, async () => ({ value: 42 }));
    expect(result).toEqual({ value: 42 });
  });

  it('returns cached value without calling fetch again on cache hit', async () => {
    let calls = 0;
    const fetch = async () => {
      calls++;
      return 'data';
    };

    await cacheOrFetch('test:hit', OPTIONS, fetch);
    const second = await cacheOrFetch('test:hit', OPTIONS, fetch);

    expect(second).toBe('data');
    expect(calls).toBe(1);
  });

  it('uses different keys independently', async () => {
    await cacheOrFetch('key:a', OPTIONS, async () => 'A');
    await cacheOrFetch('key:b', OPTIONS, async () => 'B');

    const a = await cacheOrFetch('key:a', OPTIONS, async () => 'WRONG');
    const b = await cacheOrFetch('key:b', OPTIONS, async () => 'WRONG');

    expect(a).toBe('A');
    expect(b).toBe('B');
  });

  it('does not keep data read before a save that finishes during the fetch', async () => {
    let accounts = ['first'];
    const pageLoad = await cacheOrFetch('accounts', OPTIONS, async () => {
      const rows = accounts;
      accounts = ['first', 'second'];
      await invalidateTags(OPTIONS.tags);
      return rows;
    });
    expect(pageLoad).toEqual(['first']);

    expect(await cacheOrFetch('accounts', OPTIONS, async () => accounts)).toEqual([
      'first',
      'second',
    ]);
  });

  it('returns the data without storing it when the tag versions cannot be read', async () => {
    getCacheManager().readTagVersions = async () => null;

    expect(await cacheOrFetch('accounts', OPTIONS, async () => 'fetched')).toBe('fetched');

    expect(await getCacheManager().get('accounts')).toBeNull();
  });
});
