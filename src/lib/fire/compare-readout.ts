import type { FireProjectionResponse, FireProjectionYear } from '@/lib/contracts/fire-analytics';
import { formatMoneyString } from './format';
import { targetValueText, type SimulatorTargetMode } from './simulator-readout';

export type FireOptionKey = 'keep_saving' | 'stop_saving' | 'part_time';

export const FIRE_OPTIONS: ReadonlyArray<{ key: FireOptionKey; title: string }> = [
  { key: 'keep_saving', title: 'Keep saving' },
  { key: 'stop_saving', title: 'Stop saving early' },
  { key: 'part_time', title: 'Go part-time' },
];

export interface FireOptionReadout {
  key: FireOptionKey;
  title: string;
  when: string;
  isReached: boolean;
  detail: string;
}

export interface CompareTableRow {
  when: string;
  keepSaving: string;
  stopSaving: string;
  partTime: string;
  enough: string;
}

const isPositive = (amount: string) => /[1-9]/.test(amount) && !amount.startsWith('-');

function whenText(year: FireProjectionYear): string {
  if (year.index === 0) return 'Today';
  if (year.age !== null) return `Age ${year.age}`;
  return `In ${year.index} ${year.index === 1 ? 'year' : 'years'}`;
}

const notByText = (year: FireProjectionYear) =>
  year.age === null ? `Not by ${year.year}` : `Not by age ${year.age}`;

const stopWorkText = (year: FireProjectionYear) =>
  year.age === null ? `in ${year.year}` : `at ${year.age}`;

export function stopWorkValueText(mode: SimulatorTargetMode, value: number): string {
  const text = targetValueText(mode, value);
  return mode === 'age' ? text : `In ${text}`;
}

export function enoughToStopWork(projection: FireProjectionResponse): string[] {
  const field =
    projection.comparison.withdrawal === 'primary' ? 'target_primary' : 'target_conservative';
  return projection.years.map((year) => year[field]);
}

export function buildCompareReadout(projection: FireProjectionResponse): FireOptionReadout[] {
  const { years, comparison, currency } = projection;
  const money = (amount: string) => formatMoneyString(amount, currency);
  const last = years.at(-1)!;
  const stopWork = years[comparison.stop_work_index]!;

  const keepSavingDetail = (year: FireProjectionYear | null): string => {
    const needed = money(comparison.keep_saving.needed);
    if (year?.index === 0)
      return `Your ${money(year.portfolio)} already covers the ${needed} you need.`;
    if (year) return `Stop work in ${year.year}. You need ${needed}.`;
    const isAdding = years.some((candidate) => isPositive(candidate.contribution));
    return isAdding ? `You need ${needed}.` : `You need ${needed}, but nothing is being added now.`;
  };

  const stopSavingDetail = (year: FireProjectionYear | null): string => {
    if (!year) return `Your money can't reach ${money(comparison.stop_saving.needed)} by then.`;
    if (year.index === stopWork.index) {
      return `You need to keep saving until you stop work ${stopWorkText(stopWork)}.`;
    }
    const start = year.index === 0 ? 'today' : String(year.year);
    return `From ${start}, work only to pay the bills. Your ${money(year.portfolio)} grows by itself until you stop work ${stopWorkText(stopWork)}.`;
  };

  const partTimeDetail = (year: FireProjectionYear | null): string => {
    if (!year) return `You need ${money(comparison.part_time.needed)}.`;
    const start = year.index === 0 ? 'today' : String(year.year);
    return isPositive(comparison.part_time.needed)
      ? `From ${start}, part-time pay covers some bills. Your ${money(year.portfolio)} covers the rest.`
      : `From ${start}, part-time pay covers all the bills.`;
  };

  const details = {
    keep_saving: keepSavingDetail,
    stop_saving: stopSavingDetail,
    part_time: partTimeDetail,
  };

  return FIRE_OPTIONS.map(({ key, title }) => {
    const { index } = comparison[key];
    const year = index === null ? null : years[index]!;
    return {
      key,
      title,
      when: year ? whenText(year) : notByText(key === 'stop_saving' ? stopWork : last),
      isReached: year !== null,
      detail: details[key](year),
    };
  });
}

export function compareAnnouncement(readout: readonly FireOptionReadout[]): string {
  return readout.map((option) => `${option.title}: ${option.when}.`).join(' ');
}

export function buildCompareRows(projection: FireProjectionResponse): CompareTableRow[] {
  const { years, comparison, currency } = projection;
  const money = (amount: string) => formatMoneyString(amount, currency);
  const enough = enoughToStopWork(projection);
  const keepSavingEnd = comparison.keep_saving.index ?? years.length;

  const branchCell = (key: 'stop_saving' | 'part_time', year: FireProjectionYear): string => {
    const { index, portfolio } = comparison[key];
    if (index === null) return 'Not reached';
    if (year.index < index) return money(year.portfolio);
    const amount = portfolio[year.index - index];
    return amount === undefined ? 'Work stopped' : money(amount);
  };

  return years.map((year) => ({
    when: year.age === null ? String(year.year) : `${year.age} (${year.year})`,
    keepSaving: year.index > keepSavingEnd ? 'Work stopped' : money(year.portfolio),
    stopSaving: branchCell('stop_saving', year),
    partTime: branchCell('part_time', year),
    enough: money(enough[year.index]!),
  }));
}
