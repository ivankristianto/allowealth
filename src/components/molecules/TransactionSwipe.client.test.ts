import { describe, expect, it } from 'bun:test';
import { classifyMove, releaseOutcome, SWIPE_OPEN_PX } from './TransactionSwipe.client';

describe('classifyMove', () => {
  it('waits until the finger passes the slop', () => {
    expect(classifyMove(-6, 4, false)).toBeNull();
  });

  it('locks to a left swipe only when the drag is clearly horizontal', () => {
    expect(classifyMove(-30, 5, false)).toBe('swipe');
    expect(classifyMove(-20, 18, false)).toBe('other');
    expect(classifyMove(4, 40, false)).toBe('other');
  });

  it('lets an open row be dragged back right, but not a closed one', () => {
    expect(classifyMove(30, 2, false)).toBe('other');
    expect(classifyMove(30, 2, true)).toBe('swipe');
  });
});

describe('releaseOutcome', () => {
  it('deletes only past 55% of the row width', () => {
    expect(releaseOutcome(-215, 390)).toBe('delete');
    expect(releaseOutcome(-214, 390)).toBe('open');
  });

  it('opens the actions past a short drag, and snaps shut otherwise', () => {
    expect(releaseOutcome(-SWIPE_OPEN_PX, 390)).toBe('open');
    expect(releaseOutcome(-57, 390)).toBe('open');
    expect(releaseOutcome(-40, 390)).toBe('close');
  });
});
