import { describe, expect, test } from 'bun:test';
import { convertAmount } from './fx';
import {
  moneyString,
  percentOf,
  percentString,
  rateString,
  reportedRateString,
  reportingDecimals,
  storedAmountString,
  sumDecimals,
  moneyStringsSummingTo,
  toDecimal,
} from './money';

describe('money rounding and serialization', () => {
  test('IDR, JPY and KRW report whole units, other currencies 2 decimals', () => {
    expect(reportingDecimals('IDR')).toBe(0);
    expect(reportingDecimals('JPY')).toBe(0);
    expect(reportingDecimals('KRW')).toBe(0);
    expect(reportingDecimals('USD')).toBe(2);
    expect(reportingDecimals('SGD')).toBe(2);
  });

  test('rounds half up, once, on output', () => {
    expect(moneyString('1250000.5', 'IDR')).toBe('1250001');
    expect(moneyString('1250000.49', 'IDR')).toBe('1250000');
    expect(moneyString('10.005', 'USD')).toBe('10.01');
    expect(moneyString('10.004', 'USD')).toBe('10.00');
    expect(moneyString('-10.005', 'USD')).toBe('-10.01');
  });

  test('never prints a negative zero', () => {
    expect(moneyString('-0.001', 'USD')).toBe('0.00');
    expect(moneyString('-0.4', 'IDR')).toBe('0');
    expect(percentString('-0.00001')).toBe('0.00');
  });

  test('sums cents that binary floats get wrong', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumDecimals(['0.1', '0.2']).toFixed()).toBe('0.3');
    expect(sumDecimals(['10.10', '20.20']).toFixed()).toBe('30.3');
  });

  test('keeps every digit of an IDR amount beyond the float-safe integer range', () => {
    const large = '900719925474099312';
    expect(Number(large).toString()).not.toBe(large);
    expect(sumDecimals([large, '1']).toFixed()).toBe('900719925474099313');
    expect(moneyString(large, 'IDR')).toBe(large);
  });

  test('never serializes in exponent notation', () => {
    expect(storedAmountString('1e21')).toBe('1000000000000000000000');
    expect(rateString('0.0000615')).toBe('0.000062');
    expect(moneyString('1e15', 'IDR')).toBe('1000000000000000');
  });

  test('converts USD to IDR exactly, then rounds to whole rupiah', () => {
    expect(convertAmount('1234.56', '16250.75').toFixed()).toBe('20062525.92');
    expect(moneyString(convertAmount('1234.56', '16250.75'), 'IDR')).toBe('20062526');
  });

  test('converts IDR to USD with a 6-decimal inverse rate and rounds to cents', () => {
    const idrPerUsd = toDecimal('16000');
    const usdPerIdr = toDecimal(1).dividedBy(idrPerUsd);
    expect(rateString(usdPerIdr)).toBe('0.000063');
    // The unrounded inverse keeps the round trip exact
    expect(moneyString(convertAmount('8000000', usdPerIdr), 'USD')).toBe('500.00');
  });

  test('summing many converted cents does not drift', () => {
    const converted = Array.from({ length: 1000 }, () => convertAmount('0.01', '16250'));
    expect(moneyString(sumDecimals(converted), 'IDR')).toBe('162500');
  });

  test('percentOf returns null for a zero total and full precision otherwise', () => {
    expect(percentOf('5', '0')).toBeNull();
    expect(percentString(percentOf('1', '3')!)).toBe('33.33');
    expect(percentString(percentOf('2', '3')!)).toBe('66.67');
  });

  test('rejects values that are not finite decimals', () => {
    expect(() => toDecimal('abc')).toThrow();
    expect(() => toDecimal(Number.NaN)).toThrow('Not a finite decimal');
    expect(() => toDecimal(Number.POSITIVE_INFINITY)).toThrow('Not a finite decimal');
  });
});

describe('reportedRateString', () => {
  test('keeps a stored-direction rate at its 6 decimals', () => {
    expect(reportedRateString('15850.123456')).toBe('15850.123456');
    expect(reportedRateString('16250')).toBe('16250');
    expect(reportedRateString('16250.1234564')).toBe('16250.123456');
  });

  test('gives a reciprocal 12 significant digits, so multiplying by it round-trips', () => {
    const reciprocal = toDecimal(1).dividedBy('15850.123456');
    const reported = reportedRateString(reciprocal);

    expect(reported).toBe('0.0000630909912327');
    expect(toDecimal('1000000').times(reported).toFixed(2)).toBe('63.09');
    expect(reportedRateString(toDecimal(1).dividedBy('2500000'))).toBe('0.0000004');
  });
});

describe('moneyStringsSummingTo', () => {
  test('gives the rounding difference to the largest part', () => {
    // 0.4 + 0.4 + 10.4 = 11.2: rounded one by one the parts add up to 10, not 11
    expect(moneyStringsSummingTo(['0.4', '0.4', '10.4'], '11.2', 'IDR')).toEqual(['0', '0', '11']);
    // 0.5 + 0.5 + 10.5 = 11.5 is 12, where the parts rounded one by one add up to 13
    expect(moneyStringsSummingTo(['0.5', '0.5', '10.5'], '11.5', 'IDR')).toEqual(['1', '1', '10']);
  });

  test('keeps cents for USD and leaves parts that already add up', () => {
    expect(moneyStringsSummingTo(['1.005', '2.005'], '3.01', 'USD')).toEqual(['1.01', '2.00']);
    expect(moneyStringsSummingTo(['1.25', '2.50'], '3.75', 'USD')).toEqual(['1.25', '2.50']);
  });

  test('does not hide a gap wider than rounding explains', () => {
    expect(moneyStringsSummingTo(['10', '20'], '50', 'IDR')).toEqual(['10', '20']);
    expect(moneyStringsSummingTo([], '0', 'IDR')).toEqual([]);
  });
});
