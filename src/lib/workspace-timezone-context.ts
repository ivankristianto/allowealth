import { AsyncLocalStorage } from 'node:async_hooks';
import type { IDatabase } from '@/db';

const timezones = new AsyncLocalStorage<WeakMap<IDatabase, Map<string, Promise<string>>>>();

export function withWorkspaceTimezones<T>(run: () => T): T {
  return timezones.run(new WeakMap(), run);
}

export async function readWorkspaceTimezone(
  db: IDatabase,
  id: string,
  read: () => Promise<string>
): Promise<string> {
  const context = timezones.getStore();
  if (!context) return read();

  let reads = context.get(db);
  if (!reads) {
    reads = new Map();
    context.set(db, reads);
  }
  const existing = reads.get(id);
  if (existing) return existing;

  const pending = read();
  reads.set(id, pending);
  try {
    return await pending;
  } catch (error) {
    if (reads.get(id) === pending) reads.delete(id);
    throw error;
  }
}

export function forgetWorkspaceTimezone(db: IDatabase, id: string): void {
  timezones.getStore()?.get(db)?.delete(id);
}
