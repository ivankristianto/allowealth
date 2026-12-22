import type { ComparableFacts } from './facts';

export type SeriesTone = 'own' | 'growth' | 'balance' | 'baseline' | 'target' | 'kept';

export type ChartAmounts = readonly (string | null)[];

export interface ChartSeries {
  label: string;
  tone: SeriesTone;
  mark: 'bar' | 'line';
  amounts: ChartAmounts;
}

export interface CalculatorChart {
  elapsedMonths: readonly number[];
  series: readonly ChartSeries[];
  total?: { label: string; amounts: ChartAmounts };
  lineWhenKept?: ChartAmounts;
}

export interface CalculatorView {
  lead: string;
  figure: string;
  split: readonly { text: string; tone?: SeriesTone }[];
  note: { strong?: string; text: string };
  scenario: string;
  comparison: ComparableFacts;
  charts: Readonly<Record<string, CalculatorChart>>;
  tables: Readonly<Record<string, readonly (readonly string[])[]>>;
}
