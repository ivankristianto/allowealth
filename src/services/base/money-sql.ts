import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { decimalAdd, decimalMultiply } from '@/lib/utils/decimal';

// SQLite reads a decimal TEXT amount as REAL, so summing it directly drifts by
// fractions of a cent. Every currency stores at most 2 decimals (CURRENCY_META
// `decimals`, AMOUNT_PATTERN), so summing whole cents and dividing once is exact.
const MINOR_UNITS = 100;
const SUM_CHUNK = 1_000_000_000;

/** One row's amount as integer cents. */
export function moneyCents(amount: SQLWrapper): SQL<number> {
  return sql<number>`CAST(ROUND(${amount} * ${sql.raw(String(MINOR_UNITS))}) AS INTEGER)`;
}

/** Sum of integer cents, for ORDER BY and comparisons. */
export function sumCents(cents: SQLWrapper): SQL<number> {
  return sql<number>`COALESCE(SUM(${cents}), 0)`;
}

/** Exact money total of a cents expression, 0 when there are no rows. */
export function sumMoney(cents: SQLWrapper): SQL<string> {
  return sql<string>`(${sumCents(cents)} / ${sql.raw(`${MINOR_UNITS}.0`)})`;
}

/** Exact money total of an amount column. */
export function sumAmount(amount: SQLWrapper): SQL<string> {
  return sumMoney(moneyCents(amount));
}

function exactMoneyCents(amount: SQLWrapper): SQL<number> {
  const dot = sql<number>`INSTR(${amount}, '.')`;
  const fraction = sql<number>`CASE WHEN ${dot} = 0 THEN 0
    ELSE CAST(SUBSTR(${amount} || '00', ${dot} + 1, 2) AS INTEGER) END`;
  const signedFraction = sql<number>`CASE WHEN SUBSTR(${amount}, 1, 1) = '-' THEN -${fraction}
    ELSE ${fraction} END`;
  return sql<number>`CAST(${amount} AS INTEGER) * ${sql.raw(String(MINOR_UNITS))} + ${signedFraction}`;
}

/** Sum stored decimal text in integer cents and read the sum without driver Number conversion. */
export function sumExactMoneyCents(amount: SQLWrapper): SQL<string> {
  return sql<string>`CAST(${sumCents(exactMoneyCents(amount))} AS TEXT)`;
}

/** Split each cent value before summing so aggregate cents can exceed SQLite's int64. */
export function sumExactMoneyParts(amount: SQLWrapper) {
  const cents = exactMoneyCents(amount);
  const chunk = sql.raw(String(SUM_CHUNK));
  return {
    major: sql<string>`CAST(${sumCents(sql`(${cents}) / ${chunk}`)} AS TEXT)`,
    minor: sql<string>`CAST(${sumCents(sql`(${cents}) % ${chunk}`)} AS TEXT)`,
  };
}

export function exactMoneyPartsTotal({ major, minor }: { major: string; minor: string }): string {
  return decimalAdd(
    decimalMultiply(major, SUM_CHUNK / MINOR_UNITS),
    decimalMultiply(minor, 1 / MINOR_UNITS)
  );
}
