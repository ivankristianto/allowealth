import { describe, expect, it } from 'bun:test';
import { axisCaption, axisTick, axisUnit } from './axis-unit';

describe('chart axis unit', () => {
  it('picks the largest unit the maximum reaches', () => {
    expect(axisUnit(1_200_000_000_000).label).toBe('trillions');
    expect(axisUnit(6_540_000_000).label).toBe('billions');
    expect(axisUnit(80_000_000).label).toBe('millions');
    expect(axisUnit(12_500).label).toBe('thousands');
    expect(axisUnit(950)).toEqual({ divisor: 1, label: '' });
    expect(axisUnit(0).label).toBe('');
  });

  it('names the unit in words beside the currency', () => {
    expect(axisCaption('IDR', axisUnit(80_000_000))).toBe('IDR · millions');
    expect(axisCaption('USD', axisUnit(500))).toBe('USD');
  });

  it('writes ticks in that unit', () => {
    const millions = axisUnit(80_000_000);
    expect(axisTick(60_000_000, millions)).toBe('60');
    expect(axisTick(2_500_000, millions)).toBe('2.5');
    expect(axisTick(0, millions)).toBe('0');
    expect(axisTick(8e24, axisUnit(8e24))).toBe('8e+12');
  });
});
