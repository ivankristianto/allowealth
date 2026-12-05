export const CALCULATOR_TABS = ['compound', 'loan', 'savings'] as const;
export type CalculatorTab = (typeof CALCULATOR_TABS)[number];
export const DEFAULT_CALCULATOR_TAB: CalculatorTab = 'compound';

export function parseCalculatorTab(value: string | null | undefined): CalculatorTab {
  return CALCULATOR_TABS.find((tab) => tab === value) ?? DEFAULT_CALCULATOR_TAB;
}

/** Writes `tab` the way the page reads it: left out for the default tab. */
export function writeCalculatorTab(params: URLSearchParams, tab: CalculatorTab): URLSearchParams {
  if (tab === DEFAULT_CALCULATOR_TAB) params.delete('tab');
  else params.set('tab', tab);
  return params;
}
