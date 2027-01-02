import { loanCalculator } from './loan-calculator';
import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { compoundCalculator } from './compound-calculator';
import { blankValues } from './scenario';
import { loadStored, saveStored } from './scenario-storage.client';
import { forgetStoredScenarios, storedScenarioKey } from './stored-scenarios.client';

const dom = useHappyDom('');
const values = compoundCalculator.example('IDR');
const key = storedScenarioKey('sign-in-1', 'IDR', 'compound');
const nothing = { current: null, own: [], kept: null };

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

  test('one invalid entry preserves other rows and valid parts on reload', () => {
    const current = {
      ...loanCalculator.example('IDR'),
      changes: '36:11,48:1234,10800:1234',
      oneOff: '12:50,24:bad',
    };
    const own = ['changes', 'oneOff'];
    saveStored(key, { current, own, kept: current });
    const restored = { ...current, changes: '36:11,48:,10800:', oneOff: '12:50,24:' };
    expect(loadStored(key, loanCalculator)).toEqual({ current: restored, own, kept: restored });
  });
  test('come back for the same sign-in and currency only', () => {
    saveStored(key, { current: values, own: ['rate'], kept: null });
    expect(loadStored(key, compoundCalculator)).toEqual({
      current: values,
      own: ['rate'],
      kept: null,
    });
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
    saveStored(key, { current: values, own: ['rate'], kept: values });
    saveStored(later, { current: values, own: ['rate'], kept: null });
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
    saveStored(key, { current: values, own: ['rate'], kept: null });
    const refusing = sessionStorage;
    Object.defineProperty(refusing, 'setItem', {
      value: () => {
        throw new Error('QuotaExceededError');
      },
      configurable: true,
    });
    expect(() => saveStored(key, { current: values, own: ['rate'], kept: values })).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(loadStored(key, compoundCalculator)).toEqual(nothing);

    Object.defineProperty(globalThis, 'sessionStorage', {
      get: () => {
        throw new Error('SecurityError');
      },
      configurable: true,
    });
    expect(() => saveStored(key, { current: values, own: ['rate'], kept: null })).not.toThrow();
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
    expect(loadStored(key, compoundCalculator).own).toEqual(Object.keys(compoundCalculator.fields));
    sessionStorage.setItem(key, JSON.stringify({ current: values, own: ['rate', '<b>', 7] }));
    expect(loadStored(key, compoundCalculator).own).toEqual(['rate']);
  });
});
