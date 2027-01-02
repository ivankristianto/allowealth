import { describe, expect, it } from 'bun:test';
import { monthNavState } from './transactions-month-nav';

const months = ['12-2026', '11-2026', '10-2026'];

describe('monthNavState', () => {
  it('lets the newest month go back but not forward', () => {
    expect(monthNavState(months, '12-2026')).toEqual({ hasPrev: true, hasNext: false });
  });

  it('allows both directions in the middle', () => {
    expect(monthNavState(months, '11-2026')).toEqual({ hasPrev: true, hasNext: true });
  });

  it('stops going back at the oldest month', () => {
    expect(monthNavState(months, '10-2026')).toEqual({ hasPrev: false, hasNext: true });
  });

  it('disables both for a month outside the list', () => {
    expect(monthNavState(months, '01-2020')).toEqual({ hasPrev: false, hasNext: false });
  });
});
