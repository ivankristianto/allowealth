/** Reads pasted or uploaded "month, rate" lines for the exchange rate import. Client-safe. */

/** Same shape as the contract's FX_RATE_PATTERN; a test keeps the two in step. */
export const FX_CSV_RATE_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;
export const FX_CSV_MAX_ROWS = 240;

export interface FxCsvRow {
  /** 1-based line in the pasted text. */
  line: number;
  /** The line as typed, for the preview. */
  raw: string;
  /** Normalized YYYY-MM, null when the month could not be read. */
  month: string | null;
  rate: string | null;
  error: string | null;
}

export interface FxCsvResult {
  rows: FxCsvRow[];
  /** Rows without an error, in file order. */
  valid: Array<{ month: string; rate: string }>;
}

const MONTH_FORMS = /^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/;

function readMonth(cell: string): string | null {
  const match = MONTH_FORMS.exec(cell);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return `${match[1]}-${String(month).padStart(2, '0')}`;
}

function splitLine(line: string): string[] {
  const separator = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
  return line.split(separator).map((cell) =>
    cell
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .trim()
  );
}

function isHeader(cells: string[]): boolean {
  return /^(month|date|period)$/i.test(cells[0] ?? '');
}

/**
 * One rate per line: `2026-01,16250.5`. Commas, semicolons and tabs separate the two cells,
 * a first line that starts with "month" is skipped, and a decimal point is always a dot.
 */
export function parseFxCsv(text: string): FxCsvResult {
  const rows: FxCsvRow[] = [];
  const seen = new Map<string, number>();
  const valid: FxCsvResult['valid'] = [];

  // Excel's UTF-8 export starts with a byte order mark
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const line = index + 1;
      if (raw.trim() === '') return;
      const cells = splitLine(raw);
      if (rows.length === 0 && isHeader(cells)) return;

      const month = readMonth(cells[0] ?? '');
      const rate = cells[1] ?? '';
      let error: string | null = null;

      if (cells.length !== 2) {
        error = 'Expected two values: a month and a rate.';
      } else if (!month) {
        error = 'Month must look like 2026-01.';
      } else if (!FX_CSV_RATE_PATTERN.test(rate)) {
        error = 'Rate must be a plain number with a dot for decimals, up to 6 of them.';
      } else if (!/[1-9]/.test(rate)) {
        error = 'Rate must be greater than 0.';
      } else if (seen.has(month)) {
        error = `This month is already on line ${seen.get(month)}.`;
      } else if (valid.length >= FX_CSV_MAX_ROWS) {
        error = `Only ${FX_CSV_MAX_ROWS} rates can be imported at once.`;
      }

      if (!error && month) {
        seen.set(month, line);
        valid.push({ month, rate });
      }
      rows.push({ line, raw: raw.trim(), month, rate: error ? null : rate, error });
    });

  return { rows, valid };
}
