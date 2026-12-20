import { describe, expect, test } from 'bun:test';
import {
  EXPENSE_MARKS,
  GAIN_MARK,
  INSTRUMENT_MARKS,
  markClasses,
  passiveMark,
} from './category-marks';

describe('schedule category marks', () => {
  test('every category on the income page differs in colour and in shape or fill', () => {
    const marks = [...Object.values(INSTRUMENT_MARKS), passiveMark(0), passiveMark(1), GAIN_MARK];
    expect(new Set(marks.map((mark) => mark.swatch)).size).toBe(marks.length);
    const groups = Object.values(INSTRUMENT_MARKS).map((mark) => mark.shape);
    expect(new Set(groups).size).toBe(groups.length);
    expect(GAIN_MARK.shape).not.toBe(passiveMark(0).shape);
  });

  test('no marker uses the green that means received', () => {
    const all = [
      ...Object.values(INSTRUMENT_MARKS),
      ...Object.values(EXPENSE_MARKS),
      passiveMark(0),
      passiveMark(1),
      passiveMark(9),
      GAIN_MARK,
    ];
    expect(all.some((mark) => /success|accent/.test(mark.swatch))).toBe(false);
  });

  test('rows past the palette reuse its last entry', () => {
    expect(passiveMark(7)).toEqual(passiveMark(2));
    expect(markClasses(passiveMark(0))).toContain('bg-warning');
  });
});
