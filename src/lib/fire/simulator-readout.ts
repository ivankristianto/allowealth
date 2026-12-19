/** The simulator's text: one function for the server's first paint and the client's updates. */
import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from './format';
import { gapToTarget, type Projection, type ProjectionYear } from './projection';

export interface SimulatorReadoutContext {
  currency: Currency;
  decimals: 0 | 2;
  targetMode: 'age' | 'years';
  multiples: { primary: string; conservative: string };
}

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

/** "Age 52" when the birth year is known, else the calendar year. */
export function yearLabel(year: ProjectionYear): string {
  return year.age === null ? String(year.year) : `Age ${year.age}`;
}

function reachedText(year: ProjectionYear | null, last: ProjectionYear | undefined): string {
  if (year) {
    if (year.index === 0) return 'Covered today';
    return year.age === null ? `In ${year.year}` : `At age ${year.age}, in ${year.year}`;
  }
  if (!last) return 'Not projected';
  return last.age === null ? `Not by ${last.year}` : `Not by age ${last.age}`;
}

export function buildSimulatorReadout(
  context: SimulatorReadoutContext,
  projection: Projection,
  targetIndex: number
): SimulatorReadout {
  const money = (amount: string) => formatMoneyString(amount, context.currency);
  const last = projection.years.at(-1);
  const target = projection.years[Math.min(Math.max(targetIndex, 0), projection.years.length - 1)];
  if (!target) {
    return {
      targetLabel: 'Portfolio',
      portfolio: money('0'),
      gap: '',
      reachesPrimary: reachedText(null, last),
      reachesConservative: reachedText(null, last),
    };
  }

  const gap = gapToTarget(target.portfolio, target.targetPrimary, context.decimals);
  const short = gap.startsWith('-');
  const multiple = `${context.multiples.primary}x target`;
  return {
    targetLabel:
      target.age === null
        ? `Portfolio in ${target.year}`
        : `Portfolio at age ${target.age}, in ${target.year}`,
    portfolio: money(target.portfolio),
    gap: short
      ? `${money(gap.slice(1))} short of the ${multiple} of ${money(target.targetPrimary)}`
      : `${money(gap)} above the ${multiple} of ${money(target.targetPrimary)}`,
    reachesPrimary: reachedText(projection.reachesPrimary, last),
    reachesConservative: reachedText(projection.reachesConservative, last),
  };
}

export function buildSimulatorRows(
  context: Pick<SimulatorReadoutContext, 'currency'>,
  projection: Projection
): SimulatorTableRow[] {
  const money = (amount: string) => formatMoneyString(amount, context.currency);
  return projection.years.map((year) => ({
    when: year.age === null ? String(year.year) : `${year.age} (${year.year})`,
    contribution: money(year.contribution),
    portfolio: money(year.portfolio),
    targetPrimary: money(year.targetPrimary),
    targetConservative: money(year.targetConservative),
  }));
}
