import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';
import { createPendingDeletes } from './pendingDeletesStore';

describe('createPendingDeletes', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(commit = vi.fn(async (_id: string) => {})) {
    const settled: Array<{ id: string; error: unknown; flushed: boolean }> = [];
    const sent: string[] = [];
    const pending = createPendingDeletes({
      delayMs: 6000,
      commit,
      onSend: (id) => sent.push(id),
      onSettled: (id, result) => settled.push({ id, ...result }),
    });
    return { pending, commit, settled, sent };
  }

  it('sends the DELETE only when the delay ends', async () => {
    const { pending, commit, settled } = setup();
    pending.schedule('a');
    expect(pending.ids.get()).toEqual(['a']);
    vi.advanceTimersByTime(5999);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(commit).toHaveBeenCalledWith('a');
    await Promise.resolve();
    expect(pending.ids.get()).toEqual([]);
    expect(settled).toEqual([{ id: 'a', error: null, flushed: false }]);
  });

  it('never sends an undone delete', () => {
    const { pending, commit } = setup();
    pending.schedule('a');
    expect(pending.cancel('a')).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(commit).not.toHaveBeenCalled();
    expect(pending.ids.get()).toEqual([]);
  });

  it('flushes every waiting delete once', async () => {
    const { pending, commit } = setup();
    pending.schedule('a');
    pending.schedule('b');
    pending.flush();
    pending.flush();
    vi.advanceTimersByTime(10000);
    await Promise.resolve();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledWith('a');
    expect(commit).toHaveBeenCalledWith('b');
  });

  it('keeps the row hidden while the request is in flight, and refuses Undo then', async () => {
    let resolve: () => void = () => {};
    const commit = vi.fn((_id: string) => new Promise<void>((r) => (resolve = r)));
    const { pending, sent } = setup(commit);
    pending.schedule('a');
    vi.advanceTimersByTime(6000);
    // onSend runs before the request settles, so the Undo toast can go at once
    expect(sent).toEqual(['a']);
    expect(pending.cancel('a')).toBe(false);
    expect(pending.ids.get()).toEqual(['a']);
    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(pending.ids.get()).toEqual([]);
  });

  it('reports a failed DELETE', async () => {
    const { pending, settled } = setup(
      vi.fn(async (_id: string) => {
        throw new Error('offline');
      })
    );
    pending.schedule('a');
    vi.advanceTimersByTime(6000);
    await Promise.resolve();
    await Promise.resolve();
    expect(settled[0]?.error).toBeInstanceOf(Error);
  });
});

describe('createPendingDeletes pause', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('holds the DELETE while paused and sends it after the time that was left', async () => {
    const commit = vi.fn(async (_id: string) => {});
    const pending = createPendingDeletes({ delayMs: 6000, commit });
    pending.schedule('a');
    vi.advanceTimersByTime(2000);
    pending.pause('a');
    vi.advanceTimersByTime(60000);
    expect(commit).not.toHaveBeenCalled();
    // Undo still works while paused
    pending.resume('a');
    vi.advanceTimersByTime(3999);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(commit).toHaveBeenCalledWith('a');
  });

  it('cancels and flushes paused deletes, and ignores unknown ids', async () => {
    const commit = vi.fn(async (_id: string) => {});
    const pending = createPendingDeletes({ delayMs: 6000, commit });
    pending.schedule('a');
    pending.schedule('b');
    pending.pause('a');
    pending.pause('b');
    expect(pending.cancel('a')).toBe(true);
    pending.resume('a');
    pending.pause('missing');
    pending.flush();
    await Promise.resolve();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith('b');
  });
});
