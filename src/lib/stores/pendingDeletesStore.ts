import { atom, type ReadableAtom } from 'nanostores';

export interface PendingDeletesOptions {
  delayMs: number;
  /** Sends the DELETE. It may outlive the page, so it should use `keepalive`. */
  commit: (id: string) => Promise<void>;
  /** Runs as the DELETE goes out, before it settles: from here on Undo can't stop it. */
  onSend?: (id: string) => void;
  /** Runs once per committed id, with the error when the DELETE failed. */
  onSettled?: (id: string, result: { error: unknown; flushed: boolean }) => void;
}

export interface PendingDeletes {
  /** Ids hidden from the list: waiting for Undo, or with the DELETE in flight. */
  ids: ReadableAtom<readonly string[]>;
  schedule: (id: string) => void;
  /** Undo. False once the DELETE has been sent. */
  cancel: (id: string) => boolean;
  /** Sends every waiting DELETE now, for pagehide and navigation. */
  flush: () => void;
}

/**
 * Deletes that wait for an Undo before the request goes out. Nothing reaches the server until
 * the delay ends or the page goes away, so an undone delete never needs a restore.
 */
export function createPendingDeletes(options: PendingDeletesOptions): PendingDeletes {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const ids = atom<readonly string[]>([]);

  const remove = (id: string) => ids.set(ids.get().filter((pendingId) => pendingId !== id));

  async function send(id: string, flushed: boolean): Promise<void> {
    clearTimeout(timers.get(id));
    // Out of `timers` before the await, so a flush during the request can't send it twice
    timers.delete(id);
    options.onSend?.(id);
    let error: unknown = null;
    try {
      await options.commit(id);
    } catch (caught) {
      error = caught ?? new Error('Delete failed');
    }
    remove(id);
    options.onSettled?.(id, { error, flushed });
  }

  return {
    ids,
    schedule(id) {
      if (ids.get().includes(id)) return;
      ids.set([...ids.get(), id]);
      timers.set(
        id,
        setTimeout(() => void send(id, false), options.delayMs)
      );
    },
    cancel(id) {
      const timer = timers.get(id);
      if (timer === undefined) return false;
      clearTimeout(timer);
      timers.delete(id);
      remove(id);
      return true;
    },
    flush() {
      for (const id of [...timers.keys()]) void send(id, true);
    },
  };
}
