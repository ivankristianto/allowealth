import { AsyncLocalStorage } from 'node:async_hooks';
import { eq } from 'drizzle-orm';
import { getActiveSchema, type IDatabase, type workspaces } from '@/db';

type Workspace = typeof workspaces.$inferSelect;
type WorkspaceReads = Map<string, Promise<Workspace | null>>;
const workspaceContext = new AsyncLocalStorage<WeakMap<IDatabase, WorkspaceReads>>();

export function withWorkspaceContext<T>(run: () => T): T {
  return workspaceContext.run(new WeakMap(), run);
}

export async function findWorkspace(db: IDatabase, id: string): Promise<Workspace | null> {
  const read = async () =>
    (await db.query.workspaces.findFirst({ where: eq(getActiveSchema().workspaces.id, id) })) ??
    null;
  const context = workspaceContext.getStore();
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

export function forgetWorkspace(db: IDatabase, id: string): void {
  workspaceContext.getStore()?.get(db)?.delete(id);
}
