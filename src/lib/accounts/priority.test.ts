import { describe, it, expect } from 'bun:test';
import { calculateAccountPriority, PRIORITY_THRESHOLDS } from './priority';

describe('PRIORITY_THRESHOLDS', () => {
  it('should have correct threshold values', () => {
    expect(PRIORITY_THRESHOLDS.HIGH).toBe(30);
    expect(PRIORITY_THRESHOLDS.MEDIUM).toBe(14);
    expect(PRIORITY_THRESHOLDS.LOW).toBe(7);
  });
});

describe('calculateAccountPriority', () => {
  it('should return high priority for >30 days', () => {
    const thirtyOneDaysAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const result = calculateAccountPriority(thirtyOneDaysAgo);
    expect(result.priority).toBe('high');
    expect(result.daysSinceUpdate).toBe(31);
    expect(result.needsUpdate).toBe(true);
  });

  it('should return medium priority for >14 days', () => {
    const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    const result = calculateAccountPriority(fifteenDaysAgo);
    expect(result.priority).toBe('medium');
    expect(result.daysSinceUpdate).toBe(15);
    expect(result.needsUpdate).toBe(true);
  });

  it('should return low priority for >7 days', () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const result = calculateAccountPriority(tenDaysAgo);
    expect(result.priority).toBe('low');
    expect(result.daysSinceUpdate).toBe(10);
    expect(result.needsUpdate).toBe(true);
  });

  it('should return none priority for <=7 days', () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const result = calculateAccountPriority(fiveDaysAgo);
    expect(result.priority).toBe('none');
    expect(result.daysSinceUpdate).toBe(5);
    expect(result.needsUpdate).toBe(false);
  });

  it('should return none priority for today', () => {
    const today = new Date();
    const result = calculateAccountPriority(today);
    expect(result.priority).toBe('none');
    expect(result.daysSinceUpdate).toBe(0);
    expect(result.needsUpdate).toBe(false);
  });

  it('should return high priority for null lastUpdated', () => {
    const result = calculateAccountPriority(null);
    expect(result.priority).toBe('high');
    expect(result.daysSinceUpdate).toBe(Number.MAX_SAFE_INTEGER);
    expect(result.needsUpdate).toBe(true);
    expect(result.lastUpdated).toBe(null);
  });

  it('should return high priority for undefined lastUpdated', () => {
    const result = calculateAccountPriority(undefined);
    expect(result.priority).toBe('high');
    expect(result.daysSinceUpdate).toBe(Number.MAX_SAFE_INTEGER);
    expect(result.needsUpdate).toBe(true);
    expect(result.lastUpdated).toBe(null);
  });

  it('should handle exact threshold boundaries', () => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const result30 = calculateAccountPriority(thirtyDaysAgo);
    expect(result30.priority).toBe('medium');

    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const result14 = calculateAccountPriority(fourteenDaysAgo);
    expect(result14.priority).toBe('low');

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const result7 = calculateAccountPriority(sevenDaysAgo);
    expect(result7.priority).toBe('none');
  });
});
