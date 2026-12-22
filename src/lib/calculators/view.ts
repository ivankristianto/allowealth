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

export interface ChartGoal {
  label: string;
  amount: string;
  reached?: { index: number; label: string };
}

export interface CalculatorChart {
  id: string;
  title: string;
  points: readonly ChartPoint[];
  series: readonly ChartSeries[];
  total?: { label: string; values: readonly string[] };
  keptLine?: readonly string[];
  goal?: ChartGoal;
  startAt: 'first' | 'last';
}

export type CalculatorFact = { label: string } & (
  { amount: string } | { months: number } | { text: string }
);

export interface CalculatorView {
  lead: string;
  figure: string;
  split: readonly { text: string; tone?: SeriesTone }[];
  note: { strong?: string; text: string };
  scenario: string;
  facts: readonly CalculatorFact[];
  charts: readonly CalculatorChart[];
  table: { columns: readonly string[]; rows: readonly (readonly string[])[] };
}
