import type { CacheDriver, CacheDriverOptions, CacheSetOptions, TagVersions } from '../types';
import { INCREMENT_WITH_TTL_SCRIPT } from './increment-script';
import { CacheBackendError, describeCacheError } from './log-error';
import { RedisConnection, RedisUnavailableError } from './redis-connection';
import {
  INVALIDATE_TAGS_SCRIPT,
  SET_WITH_TAGS_SCRIPT,
  TAG_VERSION_TTL_SECONDS,
  tagKey,
  tagVersionKey,
} from './tag-scripts';
import { createLogger } from '@/lib/logger';

const log = createLogger('cache:redis');

export class RedisDriver implements CacheDriver {
  private connection: RedisConnection;
  private defaultTtl: number;
  private strict: boolean;

  constructor(url: string, defaultTtl: number = 3600, options: CacheDriverOptions = {}) {
    this.connection = new RedisConnection(url);
    this.defaultTtl = defaultTtl;
    this.strict = options.strict ?? false;
  }

  private fail(operation: string, error: unknown): void {
    const description = describeCacheError(error);
    if (!(error instanceof RedisUnavailableError)) log.warn(`${operation} failed:`, description);
    if (this.strict) throw new CacheBackendError(operation, description);
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.connection.run((redis) => redis.get(key));
      if (!raw) {
        return null;
      }

      return JSON.parse(raw) as T;
    } catch (error) {
      this.fail('Get', error);
      return null;
    }
  }

  async set<T>(key: string, value: T, options?: CacheSetOptions): Promise<void> {
    try {
      const ttl = Math.floor(options?.ttl ?? this.defaultTtl);
      const json = JSON.stringify(value);
      const tags = options?.tags;
      if (!tags?.length) {
        await this.connection.run((redis) => redis.set(key, json, 'EX', ttl));
        return;
      }

      const keys = [key, ...tags.map(tagKey), ...tags.map(tagVersionKey)];
      const args = [json, String(ttl), String(ttl + 60), ...(options?.tagVersions ?? [])];
      await this.connection.run((redis) =>
        redis.send('EVAL', [SET_WITH_TAGS_SCRIPT, String(keys.length), ...keys, ...args])
      );
    } catch (error) {
      this.fail('Set', error);
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.connection.run((redis) => redis.del(key));
    } catch (error) {
      this.fail('Delete', error);
    }
  }

  async increment(key: string, ttl: number): Promise<number> {
    try {
      const value = await this.connection.run((redis) =>
        redis.send('EVAL', [INCREMENT_WITH_TTL_SCRIPT, '1', key, String(ttl)])
      );
      return Number(value);
    } catch (error) {
      // Fail open like get/set: a cache outage must not lock users out of the app cache.
      this.fail('Increment', error);
      return 1;
    }
  }

  async getAndDelete<T>(key: string): Promise<T | null> {
    try {
      const raw = (await this.connection.run((redis) => redis.send('GETDEL', [key]))) as
        string | null;
      if (!raw) {
        return null;
      }

      return JSON.parse(raw) as T;
    } catch (error) {
      this.fail('GetAndDelete', error);
      return null;
    }
  }

  async readTagVersions(tags: string[]): Promise<TagVersions | null> {
    try {
      const versions = await this.connection.run((redis) => redis.mget(...tags.map(tagVersionKey)));
      return versions.map((version) => version ?? '');
    } catch (error) {
      this.fail('ReadTagVersions', error);
      return null;
    }
  }

  async invalidateByTags(tags: string[]): Promise<void> {
    try {
      if (tags.length === 0) {
        return;
      }

      const keys = [...tags.map(tagKey), ...tags.map(tagVersionKey)];
      const args = [crypto.randomUUID(), String(TAG_VERSION_TTL_SECONDS)];
      await this.connection.run((redis) =>
        redis.send('EVAL', [INVALIDATE_TAGS_SCRIPT, String(keys.length), ...keys, ...args])
      );
    } catch (error) {
      this.fail('InvalidateByTags', error);
    }
  }
}
