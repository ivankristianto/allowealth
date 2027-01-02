import type { OfflineCopyEnvelope } from './envelope';

const DATABASE = 'allowealth-offline-copy';
const STORE = 'copy';
const COPY_KEY = 'current';
const REVISION_KEY = 'revision';
const OWNER_KEY = 'owner';

export type StoredOfflineCopy = OfflineCopyEnvelope & { owner: string; build: string };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function inStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, finish: (value: T) => void) => void
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      let result!: T;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error);
      run(transaction.objectStore(STORE), (value) => {
        result = value;
      });
    });
  } finally {
    database.close();
  }
}

function announceChange(): void {
  const channel = new BroadcastChannel(DATABASE);
  channel.postMessage('changed');
  channel.close();
}

export function onOfflineCopyChange(handle: () => void, signal?: AbortSignal): void {
  const channel = new BroadcastChannel(DATABASE);
  channel.addEventListener('message', handle);
  signal?.addEventListener('abort', () => channel.close(), { once: true });
}

export function readOfflineCopy(): Promise<StoredOfflineCopy | undefined> {
  return inStore('readonly', (store, finish) => {
    const request = store.get(COPY_KEY);
    request.onsuccess = () => finish(request.result as StoredOfflineCopy | undefined);
  });
}

export function offlineCopyRevision(): Promise<number> {
  return inStore('readonly', (store, finish) => {
    const request = store.get(REVISION_KEY);
    request.onsuccess = () => finish((request.result as number | undefined) ?? 0);
  });
}

export async function storeOfflineCopy(
  copy: StoredOfflineCopy,
  revision: number
): Promise<boolean> {
  const stored = await inStore<boolean>('readwrite', (store, finish) => {
    const request = store.get(REVISION_KEY);
    request.onsuccess = () => {
      const current = ((request.result as number | undefined) ?? 0) === revision;
      if (current) store.put(copy, COPY_KEY);
      finish(current);
    };
  });
  if (stored) announceChange();
  return stored;
}

function removeCopy(store: IDBObjectStore): void {
  store.delete(COPY_KEY);
  const request = store.get(REVISION_KEY);
  request.onsuccess = () =>
    store.put(((request.result as number | undefined) ?? 0) + 1, REVISION_KEY);
}

export async function deleteOfflineCopy(): Promise<void> {
  await inStore<void>('readwrite', removeCopy);
  announceChange();
}

export function currentOfflineCopyOwner(): string | undefined {
  return document.querySelector<HTMLMetaElement>('meta[name="offline-copy-owner"]')?.content;
}

export async function keepOfflineCopyFor(owner: string): Promise<void> {
  const removed = await inStore<boolean>('readwrite', (store, finish) => {
    const lastOwner = store.get(OWNER_KEY);
    const stored = store.get(COPY_KEY);
    stored.onsuccess = () => {
      const copy = stored.result as StoredOfflineCopy | undefined;
      const keeps =
        owner !== '' &&
        lastOwner.result === owner &&
        (!copy || (copy.owner === owner && Date.now() < copy.expiresAt));
      if (!keeps) removeCopy(store);
      if (lastOwner.result !== owner) store.put(owner, OWNER_KEY);
      finish(!keeps);
    };
  });
  if (removed) announceChange();
}
