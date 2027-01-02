/**
 * Memory Cache Driver
 *
 * In-memory cache implementation for development and testing.
 */

import type { CacheDriver, CacheSetOptions, TagVersions } from '../types';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class MemoryDriver implements CacheDriver {
  private store = new Map<string, CacheEntry<unknown>>();
  private tags = new Map<string, Set<string>>();
  private tagVersions = new Map<string, string>();
  private defaultTtl: number;

  constructor(defaultTtl: number = 3600) {
    this.defaultTtl = defaultTtl;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.store.delete(key);
      this.removeKeyFromTags(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, options?: CacheSetOptions): Promise<void> {
    const { tags = [], tagVersions } = options ?? {};
    if (tagVersions && tags.some((tag, i) => this.tagVersion(tag) !== tagVersions[i])) return;

    const ttlSeconds = options?.ttl ?? this.defaultTtl;
    const ttlMs = ttlSeconds * 1000;
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    for (const tag of tags) {
      if (!this.tags.has(tag)) this.tags.set(tag, new Set());
      this.tags.get(tag)!.add(key);
    }
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
    this.removeKeyFromTags(key);
  }

  async readTagVersions(tags: string[]): Promise<TagVersions | null> {
    return tags.map((tag) => this.tagVersion(tag));
  }

  async invalidateByTags(tags: string[]): Promise<void> {
    const version = crypto.randomUUID();
    const keysToDelete = new Set<string>();
    for (const tag of tags) {
      this.tagVersions.set(tag, version);
      const keys = this.tags.get(tag);
      if (keys) {
        for (const key of keys) keysToDelete.add(key);
        this.tags.delete(tag);
      }
    }
    for (const key of keysToDelete) {
      this.store.delete(key);
      this.removeKeyFromTags(key);
    }
  }

  async increment(key: string, ttl: number): Promise<number> {
    const current = await this.get<number>(key);
    if (current === null) {
      this.store.set(key, { value: 1, expiresAt: Date.now() + ttl * 1000 });
      return 1;
    }

    const entry = this.store.get(key)!;
    const next = current + 1;
    entry.value = next;
    return next;
  }

  async getAndDelete<T>(key: string): Promise<T | null> {
    const value = await this.get<T>(key);
    if (value !== null) {
      await this.delete(key);
    }
    return value;
  }

  clear(): void {
    this.store.clear();
    this.tags.clear();
  }

  getStats(): { size: number; tagCount: number } {
    return { size: this.store.size, tagCount: this.tags.size };
  }

  private tagVersion(tag: string): string {
    return this.tagVersions.get(tag) ?? '';
  }

  private removeKeyFromTags(key: string): void {
    for (const [tag, keys] of this.tags.entries()) {
      keys.delete(key);
      if (keys.size === 0) this.tags.delete(tag);
    }
  }
}
