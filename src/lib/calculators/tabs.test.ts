import { describe, expect, it } from 'bun:test';
import { parseCalculatorTab, writeCalculatorTab } from './tabs';

describe('calculator tab param', () => {
  it('reads a known tab and falls back to compound for anything else', () => {
    expect(parseCalculatorTab('loan')).toBe('loan');
    expect(parseCalculatorTab('savings')).toBe('savings');
    expect(parseCalculatorTab('mortgage')).toBe('compound');
    expect(parseCalculatorTab(null)).toBe('compound');
  });

  it('writes the tab and drops it for the default, keeping other params', () => {
    const params = new URLSearchParams('foo=1');
    expect(writeCalculatorTab(params, 'loan').toString()).toBe('foo=1&tab=loan');
    expect(writeCalculatorTab(params, 'compound').toString()).toBe('foo=1');
  });
});
