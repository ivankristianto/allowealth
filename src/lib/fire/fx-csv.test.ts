import { describe, expect, it } from 'bun:test';
import { FX_RATE_PATTERN, MAX_EXCHANGE_RATES_PER_REQUEST } from '@/lib/contracts/fire-analytics';
import { FX_CSV_MAX_ROWS, FX_CSV_RATE_PATTERN, parseFxCsv } from './fx-csv';

describe('parseFxCsv', () => {
  it('reads month and rate pairs and skips a header and blank lines', () => {
    const { rows, valid } = parseFxCsv('month,rate\n2026-01,16250\n\n2026-02,16310.5\n');

    expect(valid).toEqual([
      { month: '2026-01', rate: '16250' },
      { month: '2026-02', rate: '16310.5' },
    ]);
    expect(rows.map((row) => row.line)).toEqual([2, 4]);
    expect(rows.every((row) => row.error === null)).toBe(true);
  });

  it('accepts semicolons, tabs, quotes, slashes, full dates and Windows line ends', () => {
    const { valid } = parseFxCsv('2026/3;16400\r\n2026-04-30\t16450\r\n"2026-05","16500.25"');

    expect(valid).toEqual([
      { month: '2026-03', rate: '16400' },
      { month: '2026-04', rate: '16450' },
      { month: '2026-05', rate: '16500.25' },
    ]);
  });

  it('reports each bad row with its line and keeps the good ones', () => {
    const { rows, valid } = parseFxCsv(
      [
        '2026-01,16250',
        'Jan 2026,16250',
        '2026-13,16250',
        '2026-02,abc',
        '2026-03,0',
        '2026-04',
      ].join('\n')
    );

    expect(valid).toEqual([{ month: '2026-01', rate: '16250' }]);
    expect(rows.map((row) => [row.line, row.error])).toEqual([
      [1, null],
      [2, 'Month must look like 2026-01.'],
      [3, 'Month must look like 2026-01.'],
      [4, 'Rate must be a plain number with a dot for decimals, up to 6 of them.'],
      [5, 'Rate must be greater than 0.'],
      [6, 'Expected two values: a month and a rate.'],
    ]);
  });

  it('refuses a thousands separator instead of guessing what it means', () => {
    // "16,250" splits into three cells; "16.250.000" is not a plain number
    expect(parseFxCsv('2026-01,16,250').rows[0]?.error).toBe(
      'Expected two values: a month and a rate.'
    );
    expect(parseFxCsv('2026-01;16.250.000').rows[0]?.error).toContain('plain number');
  });

  it('rejects a month that appears twice', () => {
    const { rows, valid } = parseFxCsv('2026-01,16250\n2026-1,16300');

    expect(valid).toHaveLength(1);
    expect(rows[1]?.error).toBe('This month is already on line 1.');
  });

  it('stops at the number of rates one request can carry', () => {
    const lines = Array.from({ length: FX_CSV_MAX_ROWS + 1 }, (_, index) => {
      const year = 2000 + Math.floor(index / 12);
      return `${year}-${String((index % 12) + 1).padStart(2, '0')},16000`;
    });
    const { rows, valid } = parseFxCsv(lines.join('\n'));

    expect(valid).toHaveLength(FX_CSV_MAX_ROWS);
    expect(rows.at(-1)?.error).toBe('Only 240 rates can be imported at once.');
  });

  it('ignores the byte order mark a spreadsheet export starts with', () => {
    expect(parseFxCsv('\uFEFF2026-01,16250').valid).toEqual([{ month: '2026-01', rate: '16250' }]);
    expect(parseFxCsv('\uFEFFmonth,rate\n2026-01,16250').rows).toHaveLength(1);
  });

  it('returns nothing for empty input', () => {
    expect(parseFxCsv('  \n\n')).toEqual({ rows: [], valid: [] });
  });

  it('stays in step with the API contract', () => {
    expect(FX_CSV_RATE_PATTERN.source).toBe(FX_RATE_PATTERN.source);
    expect(FX_CSV_MAX_ROWS).toBe(MAX_EXCHANGE_RATES_PER_REQUEST);
  });
});
