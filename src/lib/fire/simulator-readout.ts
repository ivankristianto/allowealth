/**
 * The simulator's text, from a projection the server computed. One function for the first
 * paint and for the client's updates. Formatting only: no arithmetic on money.
 */
import type { FireProjectionResponse, FireProjectionYear } from '@/lib/contracts/fire-analytics';
import { formatMoneyString } from './format';

export type SimulatorTargetMode = 'age' | 'years';

export interface SimulatorReadout {
  targetLabel: string;
  portfolio: string;
  gap: string;
  reachesPrimary: string;
  reachesConservative: string;
}

export interface SimulatorTableRow {
  when: string;
  contribution: string;
  portfolio: string;
  targetPrimary: string;
  targetConservative: string;
}

/** Years from today that a target slider value points at: an age, or a count of years. */
export function targetYearIndex(
  projection: Pick<FireProjectionResponse, 'years'>,
  mode: SimulatorTargetMode,
  value: number
): number {
  const startAge = projection.years[0]?.age ?? null;
  const index = mode === 'years' || startAge === null ? value : value - startAge;
  return Math.min(Math.max(index, 0), Math.max(projection.years.length - 1, 0));
}

export function targetValueText(mode: SimulatorTargetMode, value: number): string {
  return mode === 'age' ? `Age ${value}` : `${value} ${value === 1 ? 'year' : 'years'}`;
}

function reachedText(
  year: FireProjectionYear | undefined,
  last: FireProjectionYear | undefined
): string {
  if (year) {
    if (year.index === 0) return 'Covered today';
    return year.age === null ? `In ${year.year}` : `At age ${year.age}, in ${year.year}`;
  }
  if (!last) return 'Not projected';
  return last.age === null ? `Not by ${last.year}` : `Not by age ${last.age}`;
}

export function buildSimulatorReadout(
  projection: FireProjectionResponse,
  targetIndex: number
): SimulatorReadout {
  const money = (amount: string) => formatMoneyString(amount, projection.currency);
  const { years } = projection;
  const last = years.at(-1);
  const reached = (index: number | null) =>
    reachedText(index === null ? undefined : years[index], last);
  const target = years[Math.min(Math.max(targetIndex, 0), years.length - 1)];
  if (!target) {
    return {
      targetLabel: 'Portfolio',
      portfolio: money('0'),
      gap: '',
      reachesPrimary: reached(null),
      reachesConservative: reached(null),
    };
  }

  const short = target.gap_to_primary.startsWith('-');
  const multiple = `${projection.target_multiples.primary}x target`;
  return {
    targetLabel:
      target.age === null
        ? `Portfolio in ${target.year}`
        : `Portfolio at age ${target.age}, in ${target.year}`,
    portfolio: money(target.portfolio),
    gap: short
      ? `${money(target.gap_to_primary.slice(1))} short of the ${multiple} of ${money(target.target_primary)}`
      : `${money(target.gap_to_primary)} above the ${multiple} of ${money(target.target_primary)}`,
    reachesPrimary: reached(projection.reaches_primary_index),
    reachesConservative: reached(projection.reaches_conservative_index),
  };
}

export function buildSimulatorRows(projection: FireProjectionResponse): SimulatorTableRow[] {
  const money = (amount: string) => formatMoneyString(amount, projection.currency);
  return projection.years.map((year) => ({
    when: year.age === null ? String(year.year) : `${year.age} (${year.year})`,
    contribution: money(year.contribution),
    portfolio: money(year.portfolio),
    targetPrimary: money(year.target_primary),
    targetConservative: money(year.target_conservative),
  }));
}
