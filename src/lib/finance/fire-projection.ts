/**
 * FIRE projection in real terms, decimal strings in and out. Server only: the report page and
 * GET /api/reports/fire/projection run it, the browser never does.
 */
import type Decimal from 'decimal.js';
import { FinanceDecimal, toDecimal, ZERO } from './money';
import { monthIndex } from './months';

export const REAL_RETURN_RANGE = { min: 4, max: 8, step: 0.1 } as const;
export const TARGET_AGE_RANGE = { min: 45, max: 60 } as const;
const HORIZON_WITHOUT_AGE = 25;
const MIN_HORIZON = 5;

export interface ProjectionRolloff {
  /** Month of the last payment, YYYY-MM. */
  endMonth: string;
  /** One month of the installment, in the report currency. */
  monthlyAmount: string;
}

export interface ProjectionInputs {
  /** Workspace date the figures were read, YYYY-MM-DD. */
  asOf: string;
  birthYear: number | null;
  /** Decimals of the report currency: 0 for whole-unit currencies, else 2. */
  decimals: 0 | 2;
  /** Investable net worth today. */
  startingPortfolio: string;
  /** Liquid cash above the emergency fund target. */
  excessCash: string;
  /** Yearly savings that reach this portfolio: the surplus without forced savings. */
  annualContribution: string;
  annualBurn: string;
  primarySwrPct: string;
  conservativeSwrPct: string;
  /** Installments that are part of `annualBurn`. */
  rolloffs: readonly ProjectionRolloff[];
  horizonYears: number;
}

export interface ProjectionOptions {
  realReturnPct: string;
  deployExcessCash: boolean;
  redirectRolloffs: boolean;
  /** Yearly spending cut, moved from burn to savings. Clamped to 0..annualBurn. */
  annualTrim: string;
}

export interface ProjectionYear {
  /** 0 is today, 1 is twelve months from `asOf`. */
  index: number;
  year: number;
  age: number | null;
  /** Added at the end of this year; "0" for year 0. */
  contribution: string;
  portfolio: string;
  targetPrimary: string;
  targetConservative: string;
  /** portfolio - targetPrimary, negative while the portfolio is short of the target. */
  gapPrimary: string;
}

export interface Projection {
  years: ProjectionYear[];
  /** First year the portfolio covers each target, null when the horizon ends first. */
  reachesPrimary: ProjectionYear | null;
  reachesConservative: ProjectionYear | null;
}

function clamp(value: Decimal, min: Decimal, max: Decimal): Decimal {
  return FinanceDecimal.max(min, FinanceDecimal.min(value, max));
}

/** Years to project: up to the top of the target age range, at least five. */
export function projectionHorizon(asOf: string, birthYear: number | null): number {
  if (birthYear === null) return HORIZON_WITHOUT_AGE;
  const age = Number(asOf.slice(0, 4)) - birthYear;
  return Math.max(TARGET_AGE_RANGE.max - age, MIN_HORIZON);
}

/** Portfolio size a withdrawal rate asks for, as a multiple of yearly burn: 4 gives "25", 3.5 "28.6". */
export function targetMultiple(swrPct: string): string {
  return toDecimal(100).dividedBy(toDecimal(swrPct)).toDecimalPlaces(1).toString();
}

/**
 * Year k compounds the previous balance at the real return, then adds that year's savings.
 * The model, with trim and redirected installments, is in ADR 016, Simulator.
 */
export function projectPortfolio(inputs: ProjectionInputs, options: ProjectionOptions): Projection {
  const zero = ZERO;
  const burn = FinanceDecimal.max(toDecimal(inputs.annualBurn), zero);
  const trim = clamp(toDecimal(options.annualTrim || '0'), zero, burn);
  const growth = toDecimal(options.realReturnPct).dividedBy(100).plus(1);
  const surplus = toDecimal(inputs.annualContribution).plus(trim);
  const startMonth = monthIndex(inputs.asOf.slice(0, 7));
  const startYear = Number(inputs.asOf.slice(0, 4));
  const startAge = inputs.birthYear === null ? null : startYear - inputs.birthYear;
  const rolloffs = options.redirectRolloffs
    ? inputs.rolloffs.map((rolloff) => ({
        end: monthIndex(rolloff.endMonth),
        monthly: toDecimal(rolloff.monthlyAmount),
      }))
    : [];
  const swr = [inputs.primarySwrPct, inputs.conservativeSwrPct].map((pct) =>
    toDecimal(pct).dividedBy(100)
  ) as [Decimal, Decimal];

  let portfolio = toDecimal(inputs.startingPortfolio);
  if (options.deployExcessCash) portfolio = portfolio.plus(toDecimal(inputs.excessCash));

  const years: ProjectionYear[] = [];
  let reachesPrimary: ProjectionYear | null = null;
  let reachesConservative: ProjectionYear | null = null;

  for (let index = 0; index <= inputs.horizonYears; index += 1) {
    const windowEnd = startMonth + index * 12;
    let redirected = zero;
    let endedBurn = zero;
    for (const rolloff of rolloffs) {
      const freedMonths = Math.min(
        Math.max(windowEnd - Math.max(rolloff.end, windowEnd - 12), 0),
        12
      );
      if (freedMonths === 0) continue;
      redirected = redirected.plus(rolloff.monthly.times(freedMonths));
      endedBurn = endedBurn.plus(rolloff.monthly.times(12));
    }

    const contribution = index === 0 ? zero : surplus.plus(redirected);
    if (index > 0) portfolio = FinanceDecimal.max(portfolio.times(growth).plus(contribution), zero);

    const yearBurn = FinanceDecimal.max(burn.minus(trim).minus(endedBurn), zero);
    const row: ProjectionYear = {
      index,
      year: startYear + index,
      age: startAge === null ? null : startAge + index,
      contribution: contribution.toFixed(inputs.decimals),
      portfolio: portfolio.toFixed(inputs.decimals),
      targetPrimary: yearBurn.dividedBy(swr[0]).toFixed(inputs.decimals),
      targetConservative: yearBurn.dividedBy(swr[1]).toFixed(inputs.decimals),
      gapPrimary: '0',
    };
    // From the rounded figures, so the gap is what the table's two columns subtract to
    row.gapPrimary = toDecimal(row.portfolio).minus(row.targetPrimary).toFixed(inputs.decimals);
    years.push(row);
    // Compare the rounded figures, so the answer matches what the table shows.
    reachesPrimary ??= toDecimal(row.portfolio).gte(row.targetPrimary) ? row : null;
    reachesConservative ??= toDecimal(row.portfolio).gte(row.targetConservative) ? row : null;
  }

  return { years, reachesPrimary, reachesConservative };
}

/** The projected row for an age, null when the age is outside the projected years. */
export function yearAtAge(projection: Projection, age: number): ProjectionYear | null {
  return projection.years.find((year) => year.age === age) ?? null;
}
