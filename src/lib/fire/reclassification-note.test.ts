import { describe, expect, test } from 'bun:test';
import { describeReclassification, focusOrder, parsePending } from './reclassification-note';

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
      expanded: ['fire-reclass-account-more'],
    };
    expect(parsePending(JSON.stringify(note))).toEqual(note);
    expect(parsePending('{"path":"/reports/fire"}')).toBeNull();
    expect(parsePending(JSON.stringify({ ...note, rows: 'account:a' }))).toBeNull();
    expect(parsePending(JSON.stringify({ ...note, expanded: [1] }))).toBeNull();
    const { expanded: _unused, ...older } = note;
    expect(parsePending(JSON.stringify(older))).toEqual({ ...older, expanded: [] });
    expect(parsePending('not json')).toBeNull();
    expect(parsePending(null)).toBeNull();
  });
});

describe('focusOrder', () => {
  test('tries the saved row, then the rows after it, then the nearest before it', () => {
    expect(focusOrder(['a', 'b', 'c', 'd'], 'b')).toEqual(['b', 'c', 'd', 'a']);
    expect(focusOrder(['a', 'b', 'c'], 'c')).toEqual(['c', 'b', 'a']);
    expect(focusOrder(['a'], 'gone')).toEqual(['gone']);
  });
});
