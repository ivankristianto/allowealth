import { describe, expect, it } from 'bun:test';
import { signTone, summaryCardColumns, summaryPhoneColumns } from './summary-strip';

describe('signTone', () => {
  it('reads zero and positive as success, negative as danger', () => {
    expect(signTone(1)).toBe('success');
    expect(signTone(0)).toBe('success');
    expect(signTone(-0.01)).toBe('danger');
  });
});

describe('summaryPhoneColumns', () => {
  it('keeps up to three figures on one row and wraps four to 2x2', () => {
    expect(summaryPhoneColumns(1)).toBe('grid-cols-1');
    expect(summaryPhoneColumns(2)).toBe('grid-cols-2');
    expect(summaryPhoneColumns(3)).toBe('grid-cols-3');
    expect(summaryPhoneColumns(4)).toBe('grid-cols-2');
  });
});

describe('summaryCardColumns', () => {
  it('starts every count at one column and widens by container size', () => {
    expect(summaryCardColumns(1)).toBe('grid-cols-1');
    expect(summaryCardColumns(2)).toBe('grid-cols-1 @lg:grid-cols-2');
    expect(summaryCardColumns(3)).toBe('grid-cols-1 @2xl:grid-cols-3');
    expect(summaryCardColumns(4)).toBe('grid-cols-1 @lg:grid-cols-2 @5xl:grid-cols-4');
  });
});
