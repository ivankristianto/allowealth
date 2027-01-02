import { describe, expect, it } from 'bun:test';
import { CATEGORY_INTENTS } from '@/lib/enums';
import { countsTowardBurn } from './category-intent';

describe('countsTowardBurn', () => {
  it('keeps pass-through and forced savings out of burn', () => {
    expect(CATEGORY_INTENTS.filter((intent) => !countsTowardBurn(intent))).toEqual([
      'pass_through',
      'forced_savings',
    ]);
  });

  it('counts consumption, fixed obligations and a missing category', () => {
    expect(countsTowardBurn('consumption')).toBe(true);
    expect(countsTowardBurn('fixed_obligation')).toBe(true);
    expect(countsTowardBurn(null)).toBe(true);
  });
});
