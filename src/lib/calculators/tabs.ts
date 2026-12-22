export const CALCULATOR_TABS = ['compound', 'loan', 'savings'] as const;
export type CalculatorTab = (typeof CALCULATOR_TABS)[number];
export const DEFAULT_CALCULATOR_TAB: CalculatorTab = 'compound';

export function parseCalculatorTab(value: string | null | undefined): CalculatorTab {
  return CALCULATOR_TABS.find((tab) => tab === value) ?? DEFAULT_CALCULATOR_TAB;
}

export function calculatorHref(tab: CalculatorTab): string {
  return tab === DEFAULT_CALCULATOR_TAB ? '/calculators' : `/calculators?tab=${tab}`;
}
