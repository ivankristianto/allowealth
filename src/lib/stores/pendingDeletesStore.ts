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
  /** Stops the clock while the Undo toast is paused, so Undo stays possible. */
  pause: (id: string) => void;
  resume: (id: string) => void;
  /** Sends every waiting DELETE now, paused or not, for pagehide and navigation. */
  flush: () => void;
}

interface Waiting {
  /** Null while paused */
  timer: ReturnType<typeof setTimeout> | null;
  endsAt: number;
  remainingMs: number;
}

/**
 * Deletes that wait for an Undo before the request goes out. Nothing reaches the server until
 * the delay ends or the page goes away, so an undone delete never needs a restore.
 */
export function createPendingDeletes(options: PendingDeletesOptions): PendingDeletes {
  const waiting = new Map<string, Waiting>();
  const ids = atom<readonly string[]>([]);

  const remove = (id: string) => ids.set(ids.get().filter((pendingId) => pendingId !== id));

  function arm(id: string, ms: number): void {
    waiting.set(id, {
      timer: setTimeout(() => void send(id, false), ms),
      endsAt: Date.now() + ms,
      remainingMs: ms,
    });
  }

  function stop(id: string): boolean {
    const entry = waiting.get(id);
    if (!entry) return false;
    if (entry.timer !== null) clearTimeout(entry.timer);
    // Out of `waiting` before any await, so a flush during the request can't send it twice
    waiting.delete(id);
    return true;
  }

  async function send(id: string, flushed: boolean): Promise<void> {
    stop(id);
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
      arm(id, options.delayMs);
    },
    cancel(id) {
      if (!stop(id)) return false;
      remove(id);
      return true;
    },
    pause(id) {
      const entry = waiting.get(id);
      if (!entry || entry.timer === null) return;
      clearTimeout(entry.timer);
      entry.timer = null;
      entry.remainingMs = Math.max(0, entry.endsAt - Date.now());
    },
    resume(id) {
      const entry = waiting.get(id);
      if (!entry || entry.timer !== null) return;
      arm(id, entry.remainingMs);
    },
    flush() {
      for (const id of [...waiting.keys()]) void send(id, true);
    },
  };
}
