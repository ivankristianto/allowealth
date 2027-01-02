import { getCacheManager } from '@/lib/cache/cache-manager';
import type { PerfCollector } from '@/lib/perf';

export async function cacheOrFetch<T>(
  key: string,
  options: { ttl: number; tags: string[] },
  fetch: () => Promise<T>,
  perf?: PerfCollector
): Promise<T> {
  const cache = getCacheManager();

  try {
    const cached = await cache.get<T>(key, perf);
    if (cached !== null) return cached;
  } catch {
    // Cache read failure — fall through to fetch
  }

  const tagVersions = await cache.readTagVersions(options.tags).catch(() => null);
  const result = await fetch();
  if (tagVersions === null) return result;

  try {
    await cache.set(key, result, { ...options, tagVersions });
  } catch {
    // Cache write failure — return result without caching
  }

  return result;
}
