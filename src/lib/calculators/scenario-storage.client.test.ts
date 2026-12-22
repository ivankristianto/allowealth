import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { compoundCalculator } from './compound-calculator';
import { forgetStoredCalculators } from './forget-stored.client';
import { loadStored, saveStored } from './scenario-storage.client';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';

const dom = useHappyDom('');
const scenario = { values: compoundCalculator.example('IDR'), fromAccount: ['principal'] };

describe('stored scenarios', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  beforeEach(() => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: dom.window().sessionStorage,
      configurable: true,
    });
  });
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else delete (globalThis as Record<string, unknown>).sessionStorage;
  });

  test('come back for the same person and currency only', () => {
    saveStored('ana:IDR', compoundCalculator, { current: scenario, kept: null });
    expect(loadStored('ana:IDR', compoundCalculator)).toEqual({ current: scenario, kept: null });
    expect(loadStored('ana:USD', compoundCalculator).current).toBeNull();
    expect(loadStored('ben:IDR', compoundCalculator).current).toBeNull();
  });

  test('are dropped at sign-out, and nothing else is', () => {
    sessionStorage.setItem('other', '1');
    saveStored('ana:IDR', compoundCalculator, { current: scenario, kept: scenario });
    forgetStoredCalculators();
    expect(loadStored('ana:IDR', compoundCalculator)).toEqual({ current: null, kept: null });
    expect(sessionStorage.getItem('other')).toBe('1');
  });

  test('unreadable storage falls back to the example', () => {
    sessionStorage.setItem('calculators:ana:IDR:compound', '{broken');
    expect(loadStored('ana:IDR', compoundCalculator)).toEqual({ current: null, kept: null });
  });
});
