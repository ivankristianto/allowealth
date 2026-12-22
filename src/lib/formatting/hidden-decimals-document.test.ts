import { afterEach, expect, it } from 'bun:test';
import { formatCurrency } from './currency-client';

const original = Object.getOwnPropertyDescriptor(globalThis, 'document');

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'document', original);
  else Reflect.deleteProperty(globalThis, 'document');
});

it('reads hidden currencies from the html element in the browser', () => {
  const dataset: Record<string, string | undefined> = { hideDecimals: 'IDR' };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { documentElement: { dataset } },
  });

  expect(formatCurrency(1500.5, 'IDR')).toBe('Rp1.501');
  expect(formatCurrency(1500.5, 'USD')).toBe('$1,500.50');
  dataset.hideDecimals = undefined;
  expect(formatCurrency(1500.5, 'IDR')).toBe('Rp1.500,50');
});
