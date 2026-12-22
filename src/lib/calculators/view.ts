export type SeriesTone = 'own' | 'growth' | 'balance' | 'baseline' | 'target' | 'kept';

export interface ChartSeries {
  label: string;
  tone: SeriesTone;
  mark: 'bar' | 'line';
  values: readonly string[];
}

export interface ChartPoint {
  tick: string;
  name: string;
}

export interface CalculatorChart {
  id: string;
  title: string;
  points: readonly ChartPoint[];
  series: readonly ChartSeries[];
  total?: { label: string; values: readonly string[] };
  keptLine?: readonly string[];
  startAt: 'first' | 'last';
}

export interface CalculatorView {
  lead: string;
  figure: string;
  split: readonly { text: string; tone?: SeriesTone }[];
  note: { strong?: string; text: string };
  details?: string;
  monthly?: { columns: readonly string[]; rows: readonly (readonly string[])[] };
  scenario: string;
  facts: readonly { label: string; amount: string; unit?: 'months' }[];
  charts: readonly CalculatorChart[];
  table: { columns: readonly string[]; rows: readonly (readonly string[])[] };
}
