import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { RedisDriver } from './redis';

const REDIS_URL = process.env.REDIS_URL || 'redis://:changeme@localhost:6379';

/**
 * Safety check: Only allow FLUSHDB on localhost or when explicitly enabled
 * to prevent accidental data loss on shared Redis instances.
 */
function isTestSafeRedisUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    // Allow localhost, 127.0.0.1, or IPv6 loopback
    const isLocalhost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]' ||
      parsed.hostname === '::1';
    return isLocalhost || process.env.REDIS_TEST_ALLOW_FLUSH === 'true';
  } catch {
    return false;
  }
}

const testSafeRedis = isTestSafeRedisUrl(REDIS_URL);
if (!testSafeRedis) {
  console.warn(
    'Redis tests skipped: REDIS_URL does not point to localhost. ' +
      'Set REDIS_TEST_ALLOW_FLUSH=true to override (not recommended for shared Redis).'
  );
}

let redisAvailable = false;

try {
  const client = new Bun.RedisClient(REDIS_URL, {
    autoReconnect: false,
    enableOfflineQueue: false,
    connectionTimeout: 250,
  });
  await client.connect();
  await client.ping();
  client.close();
  redisAvailable = true;
} catch {
  console.warn('Redis not available, skipping RedisDriver tests');
}

// Combine availability and safety checks
const shouldRunTests = redisAvailable && testSafeRedis;

describe('RedisDriver', () => {
  let driver: RedisDriver;
  let cleanupClient: InstanceType<typeof Bun.RedisClient>;

  beforeAll(() => {
    if (!shouldRunTests) {
      return;
    }

    cleanupClient = new Bun.RedisClient(REDIS_URL);
  });

  afterAll(() => {
    if (!shouldRunTests) {
      return;
    }

    cleanupClient.close();
  });

  afterEach(() => {
    if (!shouldRunTests) {
      return;
    }

    (driver as any).connection.client.close();
  });

  beforeEach(async () => {
    if (!shouldRunTests) {
      return;
    }

    await cleanupClient.send('FLUSHDB', []);
    driver = new RedisDriver(REDIS_URL);
  });

  describe('get/set', () => {
    it('should return null for missing key', async () => {
      if (!shouldRunTests) return;

      const result = await driver.get('nonexistent');
      expect(result).toBeNull();
    });

    it('should store and retrieve value', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', { foo: 'bar' });
      const result = await driver.get<{ foo: string }>('key1');
      expect(result).toEqual({ foo: 'bar' });
    });

    it('should handle string values', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 'hello');
      const result = await driver.get<string>('key1');
      expect(result).toBe('hello');
    });

    it('should handle numeric values', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 42);
      const result = await driver.get<number>('key1');
      expect(result).toBe(42);
    });

    it('should handle nested objects', async () => {
      if (!shouldRunTests) return;

      const data = { a: { b: [1, 2, 3] }, c: null };
      await driver.set('key1', data);
      const result = await driver.get('key1');
      expect(result).toEqual(data);
    });
  });

  describe('delete', () => {
    it('should delete existing key', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 'value');
      await driver.delete('key1');
      const result = await driver.get('key1');
      expect(result).toBeNull();
    });

    it('should not throw for nonexistent key', async () => {
      if (!shouldRunTests) return;

      await expect(driver.delete('nonexistent')).resolves.toBeUndefined();
    });
  });

  describe('invalidateByTags', () => {
    it('should invalidate keys with matching tags', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 'value1', { tags: ['tag:a', 'tag:b'] });
      await driver.set('key2', 'value2', { tags: ['tag:a'] });
      await driver.set('key3', 'value3', { tags: ['tag:c'] });

      await driver.invalidateByTags(['tag:a']);

      expect(await driver.get('key1')).toBeNull();
      expect(await driver.get('key2')).toBeNull();
      expect(await driver.get('key3')).toBe('value3');
    });

    it('should invalidate keys matching any of the tags', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 'value1', { tags: ['tag:a'] });
      await driver.set('key2', 'value2', { tags: ['tag:b'] });
      await driver.set('key3', 'value3', { tags: ['tag:c'] });

      await driver.invalidateByTags(['tag:a', 'tag:b']);

      expect(await driver.get('key1')).toBeNull();
      expect(await driver.get('key2')).toBeNull();
      expect(await driver.get('key3')).toBe('value3');
    });

    it('should handle empty tags array', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', 'value1');
      await driver.invalidateByTags([]);
      expect(await driver.get('key1')).toBe('value1');
    });

    it('clears a copy that a page stored after the first command of an earlier invalidation', async () => {
      if (!shouldRunTests) return;

      const tags = ['workspace:1'];
      const pageLoad = new RedisDriver(REDIS_URL);
      const connection = (driver as any).connection;
      const run = connection.run.bind(connection);
      connection.run = async (firstCommand: unknown) => {
        connection.run = run;
        const reply = await run(firstCommand);
        await pageLoad.set('accounts', ['first'], { tags });
        return reply;
      };
      await driver.invalidateByTags(tags);
      (pageLoad as any).connection.client.close();

      await driver.invalidateByTags(tags);

      expect(await driver.get('accounts')).toBeNull();
    });

    it('does not store a value read before an invalidation of any of its tags', async () => {
      if (!shouldRunTests) return;

      const tags = ['tag:a', 'tag:b'];
      const versionsBeforeSave = (await driver.readTagVersions(tags))!;
      await driver.invalidateByTags(['tag:b']);

      await driver.set('key1', 'old', { tags, tagVersions: versionsBeforeSave });
      expect(await driver.get('key1')).toBeNull();

      const versionsAfterSave = (await driver.readTagVersions(tags))!;
      await driver.set('key1', 'new', { tags, tagVersions: versionsAfterSave });
      expect(await driver.get<string>('key1')).toBe('new');
    });
  });

  describe('increment', () => {
    it('creates the counter with a TTL and increments it', async () => {
      if (!shouldRunTests) return;

      expect(await driver.increment('counter', 60)).toBe(1);
      expect(await driver.increment('counter', 60)).toBe(2);

      const ttl = Number(await cleanupClient.send('TTL', ['counter']));
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    });

    it('does not extend the TTL on later increments', async () => {
      if (!shouldRunTests) return;

      await driver.increment('counter', 60);
      await cleanupClient.send('EXPIRE', ['counter', '5']);
      await driver.increment('counter', 60);

      expect(Number(await cleanupClient.send('TTL', ['counter']))).toBeLessThanOrEqual(5);
    });
  });

  describe('getAndDelete', () => {
    it('returns the value and deletes the key', async () => {
      if (!shouldRunTests) return;

      await driver.set('key1', { foo: 'bar' });
      expect(await driver.getAndDelete('key1')).toEqual({ foo: 'bar' });
      expect(await driver.get('key1')).toBeNull();
    });

    it('returns null for a missing key', async () => {
      if (!shouldRunTests) return;

      expect(await driver.getAndDelete('missing')).toBeNull();
    });
  });

  describe('fail-silent', () => {
    it('should return null on get error', async () => {
      const badDriver = new RedisDriver(REDIS_URL);
      (badDriver as any).connection = {
        run: async () => {
          throw new Error('Connection failed');
        },
      };

      const result = await badDriver.get('key1');
      expect(result).toBeNull();
    });
  });
});
