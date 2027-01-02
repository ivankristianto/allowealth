import { describe, expect, it } from 'bun:test';
import { calculatorHref, CALCULATOR_TABS, parseCalculatorTab } from './tabs';

describe('calculator tab param', () => {
  it('reads a known tab and falls back to compound for anything else', () => {
    expect(parseCalculatorTab('loan')).toBe('loan');
    expect(parseCalculatorTab('savings')).toBe('savings');
    expect(parseCalculatorTab('mortgage')).toBe('compound');
    expect(parseCalculatorTab(null)).toBe('compound');
  });

  it('links to each tab in the form the page reads, bare for the default', () => {
    expect(calculatorHref('compound')).toBe('/calculators');
    for (const tab of CALCULATOR_TABS) {
      const url = new URL(calculatorHref(tab), 'http://localhost');
      expect(parseCalculatorTab(url.searchParams.get('tab'))).toBe(tab);
    }
  });
});
