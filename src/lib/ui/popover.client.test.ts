import { describe, expect, it } from 'bun:test';
import { computePosition, nextMenuIndex, resolvePlacement } from './popover.client';

const viewport = { width: 390, height: 844 };
const panel = { width: 160, height: 200 };
const trigger = { top: 100, bottom: 144, left: 300, right: 344 };

describe('resolvePlacement', () => {
  it('defaults to bottom-start and otherwise follows data-placement', () => {
    expect(resolvePlacement({})).toBe('bottom-start');
    expect(resolvePlacement({ placement: 'top-end' })).toBe('top-end');
  });
});

describe('computePosition', () => {
  it('opens below the trigger, right edges aligned, for bottom-end', () => {
    expect(computePosition(trigger, panel, viewport, 'bottom-end')).toEqual({
      top: 144,
      left: 184,
    });
  });

  it('clamps a start-aligned panel that would run past the right edge', () => {
    expect(computePosition(trigger, panel, viewport, 'bottom-start')).toEqual({
      top: 144,
      left: 222,
    });
  });

  it('clamps to the left margin', () => {
    const nearLeft = { top: 100, bottom: 144, left: 0, right: 44 };
    expect(computePosition(nearLeft, panel, viewport, 'bottom-end').left).toBe(8);
  });

  it('flips above when there is no room below', () => {
    const low = { top: 700, bottom: 744, left: 10, right: 54 };
    expect(computePosition(low, panel, viewport, 'bottom-start').top).toBe(500);
  });

  it('flips a panel that would reach under the home indicator or the status bar', () => {
    const insets = { ...viewport, insetTop: 47, insetBottom: 34 };
    const low = { top: 566, bottom: 610, left: 10, right: 54 };
    expect(computePosition(low, panel, viewport, 'bottom-start').top).toBe(610);
    expect(computePosition(low, panel, insets, 'bottom-start').top).toBe(366);
    const high = { top: 230, bottom: 274, left: 10, right: 54 };
    expect(computePosition(high, panel, viewport, 'top-start').top).toBe(30);
    expect(computePosition(high, panel, insets, 'top-start').top).toBe(274);
  });

  it('flips below when a top panel has no room above', () => {
    expect(computePosition(trigger, panel, viewport, 'top-end').top).toBe(144);
  });

  it('stays inside the viewport when neither side fits', () => {
    const tall = { width: 160, height: 750 };
    expect(computePosition(trigger, tall, viewport, 'bottom-start').top).toBe(86);
    const taller = { width: 160, height: 900 };
    expect(computePosition(trigger, taller, viewport, 'bottom-start').top).toBe(8);
  });
});

describe('nextMenuIndex', () => {
  it('starts at the first or last item when none has focus', () => {
    expect(nextMenuIndex('ArrowDown', -1, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', -1, 4)).toBe(3);
  });

  it('wraps at both ends', () => {
    expect(nextMenuIndex('ArrowDown', 3, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 0, 4)).toBe(3);
    expect(nextMenuIndex('ArrowDown', 1, 4)).toBe(2);
  });
});
