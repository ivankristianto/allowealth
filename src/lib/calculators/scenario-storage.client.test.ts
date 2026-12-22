import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { compoundCalculator } from './compound-calculator';
import { blankValues } from './scenario';
import { loadStored, saveStored } from './scenario-storage.client';
import { forgetStoredScenarios, storedScenarioKey } from './stored-scenarios.client';

const dom = useHappyDom('');
const values = compoundCalculator.example('IDR');
const key = storedScenarioKey('sign-in-1', 'IDR', 'compound');
const nothing = { current: null, kept: null };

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

  test('come back for the same sign-in and currency only', () => {
    saveStored(key, { current: values, kept: null });
    expect(loadStored(key, compoundCalculator)).toEqual({ current: values, kept: null });
    for (const other of [
      storedScenarioKey('sign-in-1', 'USD', 'compound'),
      storedScenarioKey('sign-in-2', 'IDR', 'compound'),
    ]) {
      expect(loadStored(other, compoundCalculator)).toEqual(nothing);
    }
  });

  test('of an earlier sign-in are deleted, the current ones stay', () => {
    const later = storedScenarioKey('sign-in-2', 'IDR', 'compound');
    sessionStorage.setItem('other', '1');
    saveStored(key, { current: values, kept: values });
    saveStored(later, { current: values, kept: null });
    forgetStoredScenarios({ except: 'sign-in-2' });
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(loadStored(later, compoundCalculator).current).toEqual(values);
    forgetStoredScenarios();
    expect(sessionStorage.getItem(later)).toBeNull();
    expect(sessionStorage.getItem('other')).toBe('1');
  });

  test('a refused write or blocked storage is reported, not thrown', () => {
    const originalWarn = console.warn;
    const warn = mock(() => {});
    console.warn = warn;
    saveStored(key, { current: values, kept: null });
    const refusing = sessionStorage;
    Object.defineProperty(refusing, 'setItem', {
      value: () => {
        throw new Error('QuotaExceededError');
      },
      configurable: true,
    });
    expect(() => saveStored(key, { current: values, kept: values })).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(loadStored(key, compoundCalculator)).toEqual(nothing);

    Object.defineProperty(globalThis, 'sessionStorage', {
      get: () => {
        throw new Error('SecurityError');
      },
      configurable: true,
    });
    expect(() => saveStored(key, { current: values, kept: null })).not.toThrow();
    expect(loadStored(key, compoundCalculator)).toEqual(nothing);
    expect(() => forgetStoredScenarios()).not.toThrow();
    console.warn = originalWarn;
  });

  test('unreadable or tampered storage never reaches the form', () => {
    sessionStorage.setItem(key, '{broken');
    expect(loadStored(key, compoundCalculator)).toEqual(nothing);
    const tampered = { principal: '<b>1</b>', contribution: '-5', rate: '4.5', every: 'daily' };
    sessionStorage.setItem(key, JSON.stringify({ current: tampered }));
    expect(loadStored(key, compoundCalculator).current).toEqual({
      ...blankValues(compoundCalculator),
      rate: '4.5',
    });
  });
});
