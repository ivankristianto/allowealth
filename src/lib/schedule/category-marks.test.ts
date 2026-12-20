import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  EXPENSE_MARKS,
  GAIN_MARK,
  INSTRUMENT_MARKS,
  markClasses,
  passiveMark,
} from './category-marks';

const incomeMarks = () => [
  ...Object.values(INSTRUMENT_MARKS),
  passiveMark('Dividends'),
  passiveMark('Interest'),
  GAIN_MARK,
];

describe('schedule category marks', () => {
  test('every category on the income page has its own colour and its own shape', () => {
    const marks = incomeMarks();
    expect(new Set(marks.map((mark) => mark.swatch)).size).toBe(marks.length);
    expect(new Set(marks.map((mark) => mark.shape)).size).toBe(marks.length);
  });

  test('no marker or tint uses a status colour or the accent green', () => {
    const all = [...incomeMarks(), ...Object.values(EXPENSE_MARKS), passiveMark('Rent')];
    const classes = all.flatMap((mark) => [mark.swatch, mark.row, mark.header]).join(' ');
    expect(classes).not.toMatch(/success|accent|warning|danger|info/);
  });

  test('a coloured category tints its rows, and its header one step stronger', () => {
    for (const mark of Object.values(INSTRUMENT_MARKS)) {
      expect(mark.row).toBe(`${mark.swatch}-surface`);
      expect(mark.header).toBe(`${mark.swatch}-surface-strong`);
    }
    expect(GAIN_MARK.row).toBe('bg-surface');
  });

  test('passive income rows are recognised by name, and anything else stays neutral', () => {
    expect(passiveMark('Stock Dividend').swatch).toBe('bg-series-4');
    expect(passiveMark('Dividen').swatch).toBe('bg-series-4');
    expect(passiveMark('Interests').swatch).toBe('bg-series-5');
    expect(passiveMark('Bunga deposito').swatch).toBe('bg-series-5');
    expect(passiveMark('Rent')).toMatchObject({ swatch: 'bg-ink-muted', row: 'bg-surface' });
    expect(markClasses(passiveMark('Interest'))).toContain('bg-series-5');
  });

  test('every series class has a token in both themes', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    const [light, dark] = css.split("[data-theme='dark']");
    const tokens = [...new Set(Object.values(INSTRUMENT_MARKS).concat(incomeMarks()))]
      .flatMap((mark) => [mark.swatch, mark.row, mark.header])
      .filter((name) => name.startsWith('bg-series-'))
      .map((name) => `${name.replace('bg-', '--color-')}:`);
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) {
      expect(light).toContain(token);
      expect(dark).toContain(token);
    }
  });
});
