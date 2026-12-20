import { describe, expect, test } from 'bun:test';
import { describeReclassification, parsePending } from './reclassification-note';

const before = { annualizedBurn: 'Rp120', investedPlusGold: 'Rp50', fireNumber: 'Rp3.000' };

describe('describeReclassification', () => {
  test('names each figure that moved with its old value, and says which did not', () => {
    const text = describeReclassification('Travel now counts as Pass-through.', before, {
      ...before,
      annualizedBurn: 'Rp100',
      fireNumber: 'Rp2.500',
    });
    expect(text).toBe(
      'Saved. Travel now counts as Pass-through. Annualized burn now Rp100, was Rp120. ' +
        'Invested plus gold unchanged at Rp50. FIRE number now Rp2.500, was Rp3.000.'
    );
  });
});

describe('parsePending', () => {
  test('reads a stored note and refuses anything malformed', () => {
    const note = {
      path: '/reports/fire',
      scrollY: 40,
      rows: ['account:a', 'category:b'],
      change: 'x',
      before,
    };
    expect(parsePending(JSON.stringify(note))).toEqual(note);
    expect(parsePending('{"path":"/reports/fire"}')).toBeNull();
    expect(parsePending(JSON.stringify({ ...note, rows: 'account:a' }))).toBeNull();
    expect(parsePending('not json')).toBeNull();
    expect(parsePending(null)).toBeNull();
  });
});
