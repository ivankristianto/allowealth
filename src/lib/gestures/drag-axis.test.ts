import { describe, expect, it } from 'bun:test';
import { dragAxis } from './drag-axis';

describe('dragAxis', () => {
  it('waits out the slop in both axes', () => {
    expect(dragAxis(9, -9)).toBeNull();
    expect(dragAxis(10, 0)).toBe('x');
    expect(dragAxis(0, -10)).toBe('y');
  });

  it('locks horizontal only when x clearly beats y', () => {
    expect(dragAxis(-30, 5)).toBe('x');
    expect(dragAxis(24, 20)).toBe('y');
    expect(dragAxis(-20, 18)).toBe('y');
  });
});
