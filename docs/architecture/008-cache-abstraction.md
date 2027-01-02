# ADR 008: Cache Abstraction Layer

## Status

Accepted

## Context

The application serves data-heavy pages where repeated workspace queries can dominate response time. We need a runtime-compatible cache abstraction that works across Bun local development and edge/runtime deployments.

## Decision

Use a service-layer cache-aside architecture with driver abstraction and tag-based invalidation.

### Components

- `CacheManager`: central runtime manager for cache operations.
- `CacheDriver` interface: consistent API for all drivers.
- `RedisDriver`: production cache backend (TCP via Bun.Redis, Bun-only). Docker Compose sets `CACHE_DRIVER=redis` by default and runs a bundled Redis service.
- `UpstashDriver`: optional hosted backend (REST API), used when `CACHE_DRIVER=upstash`.
- `MemoryDriver`: in-process cache. The default when `CACHE_DRIVER` is unset, used in dev and tests.
- `NoopDriver`: explicit no-cache mode (tests or disabled cache).

### Canonical Driver Interface

```ts
export interface CacheDriver {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, options?: CacheSetOptions): Promise<void>;
  delete(key: string): Promise<void>;
  readTagVersions(tags: string[]): Promise<TagVersions | null>;
  invalidateByTags(tags: string[]): Promise<void>;
}
```

`invalidatePattern` is not part of the current interface and should not be used in new code.

### Service-Level Pattern

`cacheOrFetch` runs steps 1 to 4. Services use it for every tagged read.

1. Read the cache key. On a hit, return the cached value.
2. On a miss, read the versions of the tags (`readTagVersions`).
3. Query the DB.
4. Store the response with its tags and the versions from step 2 (`tagVersions`). The driver stores nothing when a version has changed. When the versions cannot be read, the response is returned and not stored.
5. Mutation paths commit first, then invalidate the relevant tags.

`ProtectedLayout.astro` follows the same steps by hand, because it can refill a partial hit.

### Invalidation Policy

`invalidateTags(tags)` is the standard helper. The app cache drivers log and swallow backend errors, so a cache outage never fails the write that triggered it. A failed invalidation can leave stale entries until their TTL expires.

### Saves That Overlap Page Loads

`invalidateByTags` deletes the tagged keys and gives each tag a new version in one step. A page that read the DB before a save therefore cannot store its old data after the save cleared the cache, and a key is never stored without being listed under its tags.

`RedisDriver` and `UpstashDriver` run both steps as Lua scripts (`src/lib/cache/drivers/tag-scripts.ts`), which [Redis runs atomically](https://redis.io/docs/latest/develop/programmability/eval-intro/). The invalidation script deletes keys it finds in the tag sets, so it needs a single Redis node, not a cluster. On Upstash, leave [Lua Strict Key Locking](https://upstash.com/docs/redis/features/key-locking) off.

Versions live in `tag-version:<tag>` and expire after an hour, longer than any page load.

### Redis Outages

`RedisConnection` opens a client when a command needs one. A failed attempt pauses new attempts for one second, and commands fail at once during the pause. There is no limit on the number of attempts. A command without a reply for two seconds fails and closes its connection. The app cache and auth storage each have their own connection, and each logs one line when Redis goes away and one when it returns.

The image sets `BUN_CONFIG_DNS_TIME_TO_LIVE_SECONDS=2` so that a Redis container that returns with a new address is found within seconds.

The app cache treats an outage as a cache miss. Better Auth storage is strict, so sessions and auth rate limits fail closed until Redis returns.

### Tag Contract

- Workspace scope: `CacheTags.workspace(workspaceId)`
- User scope: `CacheTags.user(userId)`
- No global domain tags. `invalidateByTags` deletes the union of its tags, so a global tag such as `accounts` would flush that entity's cache in every workspace. A write invalidates its whole workspace (or user) instead.

## Consequences

Positive:

- Consistent cache API across environments.
- Lower repeated DB query load for hot paths.
- Clear invalidation semantics through tags and policy.

Tradeoffs:

- Cache correctness depends on complete mutation invalidation coverage.
- Tag taxonomy must remain consistent across services.

## References

- Cache implementation: `src/lib/cache/`
- Shared invalidation helper: `src/lib/cache/invalidate.ts`
- Tags: `src/lib/cache/tags.ts`
- Manager: `src/lib/cache/cache-manager.ts`
