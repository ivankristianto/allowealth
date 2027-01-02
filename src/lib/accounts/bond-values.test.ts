import { describe, expect, test } from 'bun:test';
import type { ScheduleHolding } from '@/lib/contracts/schedule';
import {
  bondValues,
  faceValueFields,
  hasFaceValue,
  holdingValueFacts,
  type BondTerms,
} from './bond-values';

const TODAY = '2027-01-02';
const bond = (overrides: Partial<BondTerms> = {}, balance = '37400') =>
  bondValues(
    {
      instrument_group: 'government_bond',
      principal: '40000',
      purchase_price: '38800',
      maturity_date: '2037-03-15',
      disposed_on: null,
      money_moved_since: false,
      ...overrides,
    },
    { balance, currency: 'USD' },
    TODAY
  );
const line = (view: ReturnType<typeof bondValues>, key: string) =>
  view.lines.find((entry) => entry.key === key);
const keys = (view: ReturnType<typeof bondValues>) => view.lines.map((entry) => entry.key);

describe('bondValues', () => {
  test('shows the face value, what was paid, and both differences', () => {
    const view = bond();
    expect(view).toMatchObject({
      faceLabel: 'Face $40,000',
      priceNow: '93.5% of face',
      notice: null,
    });
    expect(line(view, 'face')).toMatchObject({
      value: '$40,000',
      note: 'You get this back in March 2037',
    });
    expect(line(view, 'paid')).toMatchObject({ value: '$38,800', note: '97% of face' });
    expect(line(view, 'against-paid')).toMatchObject({
      value: '−$1,400',
      note: '−3.6%, without coupons',
      isGain: false,
    });
    expect(line(view, 'to-the-end')).toMatchObject({ value: '+$1,200', isGain: true });
  });

  test('the list names the face value only when it differs from the value now', () => {
    expect(bond({}, '40000').faceLabel).toBeNull();
    expect(bond({}, '40000.00').faceLabel).toBeNull();
    expect(bond({}, '40000.01').faceLabel).toBe('Face $40,000');
  });

  test('without a price only the face value is known, and what was paid can be added', () => {
    const view = bond({ purchase_price: null });
    expect(keys(view)).toEqual(['face', 'paid']);
    expect(line(view, 'paid')?.value).toBeNull();
  });

  test('a bond bought above its face value loses the difference at the end', () => {
    const atTheEnd = line(bond({ purchase_price: '41500' }), 'to-the-end');
    expect(atTheEnd).toMatchObject({ value: '−$1,500', isGain: false });
  });

  test('a sold or matured bond shows no gain and no face value in the list', () => {
    const sold = bond({ disposed_on: '2026-11-03' }, '0');
    expect(keys(sold)).toEqual(['face', 'paid']);
    expect(line(sold, 'face')?.note).toBe('Sold in November 2026');
    expect(sold.faceLabel).toBeNull();

    const matured = bond({ maturity_date: '2026-10-15', disposed_on: '2026-10-15' });
    expect(keys(matured)).toEqual(['face', 'paid']);
    expect(line(matured, 'face')?.note).toBe('Matured in October 2026');
    expect(matured.priceNow).toBeNull();
  });

  test('a planned sale or a maturity later than today still counts as held', () => {
    expect(keys(bond({ disposed_on: '2027-01-03' }))).toContain('against-paid');
    expect(keys(bond({ maturity_date: '2027-01-02' }))).not.toContain('against-paid');
  });

  test('money moved after the details were saved hides the differences and says why', () => {
    const view = bond({ money_moved_since: true }, '6400');
    expect(keys(view)).toEqual(['face', 'paid']);
    expect(view.notice).toStartWith('Money moved in or out');
    expect(bond({ money_moved_since: true, purchase_price: null }).notice).toBeNull();
  });

  test('a bond without an end date or a value leaves those lines out', () => {
    expect(keys(bond({ maturity_date: null }))).toEqual(['face', 'paid', 'against-paid']);
    expect(keys(bond({}, '0'))).toEqual(['face', 'paid', 'to-the-end']);
    expect(bond({}, '0').priceNow).toBeNull();
  });
});

describe('which accounts have a face value', () => {
  test('bonds and holdings in a bond group do, time deposits do not', () => {
    expect(hasFaceValue('bond', null)).toBe(true);
    expect(hasFaceValue('other', 'corporate_bond')).toBe(true);
    expect(hasFaceValue('time_deposit', 'government_bond')).toBe(false);
    expect(hasFaceValue('other', 'time_deposit')).toBe(false);
    expect(hasFaceValue('bank_account', null)).toBe(false);
  });

  test('a read account names both numbers, or null', () => {
    const terms: BondTerms = {
      instrument_group: 'corporate_bond',
      principal: '40000',
      purchase_price: null,
      maturity_date: null,
      disposed_on: null,
      money_moved_since: false,
    };
    expect(faceValueFields('bond', terms)).toEqual({ face_value: '40000', purchase_price: null });
    expect(faceValueFields('bond', undefined)).toEqual({ face_value: null, purchase_price: null });
  });
});

describe('holdingValueFacts', () => {
  const facts = (overrides: Partial<ScheduleHolding> = {}) =>
    holdingValueFacts({
      instrument_group: 'government_bond',
      currency: 'USD',
      principal: '40000',
      purchase_price: '38800',
      coupon_rate_pct: '5.25',
      frequency: 'semiannual',
      income_on_price_pct: '5.41',
      ...overrides,
    } as ScheduleHolding).map(({ key, value, note }) => [key, value, note]);

  test('names the same face value and price as the account, with the rate and the income', () => {
    expect(facts()).toEqual([
      ['face', '$40,000', ''],
      ['paid', '$38,800', '97% of face'],
      ['rate', '5.25%', 'a year'],
      ['income-on-price', '5.41%', 'a year, as it lands in the bank'],
    ]);
  });

  test('leaves out what is not known', () => {
    const unpriced = { purchase_price: null, income_on_price_pct: null };
    expect(facts(unpriced).map(([key]) => key)).toEqual(['face', 'rate']);
  });

  test('a deposit has an amount placed and an interest rate, in its own words', () => {
    const deposit = holdingValueFacts({
      instrument_group: 'time_deposit',
      currency: 'USD',
      principal: '5000',
      purchase_price: '5000',
      coupon_rate_pct: '4.25',
      income_on_price_pct: null,
    } as ScheduleHolding);
    expect(deposit.map(({ label, value, note }) => [label, value, note])).toEqual([
      ['Amount placed', '$5,000', ''],
      ['Interest rate', '4.25%', 'a year, counted by days'],
    ]);
  });

  test('a manual holding says its income comes from typed amounts', () => {
    expect(facts({ frequency: 'manual', coupon_rate_pct: null }).at(-1)).toEqual([
      'income-on-price',
      '5.41%',
      'a year, from the amounts you entered',
    ]);
  });
});
