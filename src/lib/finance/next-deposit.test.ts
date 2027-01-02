import { describe, expect, test } from 'bun:test';
import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import { splitDeposit } from './next-deposit';

const split = (
  balances: string[],
  targets: number[],
  deposit: string,
  currency: Currency = 'IDR'
) =>
  splitDeposit(
    balances.map((balance, index) => ({ balance, targetPct: targets[index]! })),
    deposit,
    currency
  );
const total = (parts: string[]) => Decimal.sum(...parts).toFixed();
const EMPTY = ['0', '0', '0', '0'];

describe('splitDeposit', () => {
  test('leaves out classes that stay above target after the deposit', () => {
    expect(
      split(['96000000', '210000000', '64000000', '30000000'], [35, 40, 15, 10], '10000000')
    ).toEqual(['8100000', '0', '0', '1900000']);
  });

  test('splits an empty portfolio by the targets', () => {
    expect(split(EMPTY, [35, 40, 15, 10], '10000000')).toEqual([
      '3500000',
      '4000000',
      '1500000',
      '1000000',
    ]);
  });

  test('keeps a portfolio that is exactly on target on target', () => {
    expect(split(['400', '300', '200', '100'], [40, 30, 20, 10], '1000')).toEqual([
      '400',
      '300',
      '200',
      '100',
    ]);
  });

  test('gives nothing to a class with a 0% target, held or not', () => {
    expect(split(['500000', '0', '0', '0'], [0, 100, 0, 0], '100000')).toEqual([
      '0',
      '100000',
      '0',
      '0',
    ]);
  });

  test('funds a class that holds nothing yet', () => {
    expect(split(['5000000', '5000000', '0', '0'], [40, 40, 20, 0], '1000000')).toEqual([
      '0',
      '0',
      '1000000',
      '0',
    ]);
  });

  test('puts the rounding remainder on the largest share', () => {
    expect(split(EMPTY, [40, 30, 20, 10], '1234567')).toEqual([
      '494567',
      '370000',
      '250000',
      '120000',
    ]);
  });

  test('returns zeros for a zero deposit', () => {
    expect(split(['100', '0', '0', '0'], [25, 25, 25, 25], '0')).toEqual(EMPTY);
  });

  test('splits USD to the cent', () => {
    expect(split(EMPTY, [50, 30, 20, 0], '0.05', 'USD')).toEqual(['0.03', '0.01', '0.01', '0.00']);
    expect(split(EMPTY, [35, 40, 15, 10], '100.01', 'USD')).toEqual([
      '35.00',
      '40.01',
      '15.00',
      '10.00',
    ]);
  });

  test('always adds up to the deposit with no negative part', () => {
    const portfolios = [EMPTY, ['7', '0', '900', '13'], ['96000000', '210000000', '64000000', '1']];
    const mixes = [
      [25, 25, 25, 25],
      [26, 25, 25, 24],
      [1, 33, 33, 33],
      [100, 0, 0, 0],
    ];
    const cases: Array<[Currency, string[]]> = [
      ['IDR', [...Array.from({ length: 120 }, (_, i) => String(i + 1)), '999999999999999']],
      ['USD', Array.from({ length: 120 }, (_, i) => ((i + 1) / 100).toFixed(2))],
    ];
    for (const [currency, deposits] of cases) {
      for (const deposit of deposits) {
        for (const balances of portfolios) {
          for (const mix of mixes) {
            const parts = split(balances, mix, deposit, currency);
            expect(total(parts)).toBe(new Decimal(deposit).toFixed());
            expect(parts.some((part) => part.startsWith('-'))).toBe(false);
          }
        }
      }
    }
  });
});
