import { describe, expect, test } from 'bun:test';
import { compareFacts, headlineDifference, type ComparableFacts } from './facts';

const monthly: ComparableFacts = {
  headline: 'monthlyAmount',
  facts: [
    { key: 'monthlyAmount', label: 'Each month', unit: 'money', amount: '250.50' },
    { key: 'term', label: 'Time', unit: 'months', months: 24 },
  ],
};
const time: ComparableFacts = {
  headline: 'term',
  facts: [{ key: 'term', label: 'Time to the target', unit: 'months', months: 38 }],
};

describe('comparing facts', () => {
  test('subtracts money from money and months from months', () => {
    const kept: ComparableFacts = {
      ...monthly,
      facts: [
        { key: 'term', label: 'Time', unit: 'months', months: 38 },
        { key: 'monthlyAmount', label: 'Each month', unit: 'money', amount: '200.25' },
      ],
    };
    expect(compareFacts(monthly, kept, 'USD')).toEqual([
      {
        key: 'monthlyAmount',
        label: 'Each month',
        now: '$250.50',
        kept: '$200.25',
        difference: '+$50.25',
      },
      {
        key: 'term',
        label: 'Time',
        now: '2 years',
        kept: '3 years 2 months',
        difference: '-1 year 2 months',
      },
    ]);
    expect(headlineDifference(monthly, kept, 'USD')).toBe('+$50.25');
  });

  test('a fact only one scenario has is missing, not zero', () => {
    const [amount] = compareFacts(monthly, time, 'USD');
    expect(amount).toMatchObject({ now: '$250.50', kept: null, difference: null });
    const reversed = compareFacts(time, monthly, 'USD').find(({ key }) => key === 'monthlyAmount');
    expect(reversed).toMatchObject({ now: null, kept: '$250.50', difference: null });
  });

  test('answers to different questions have no headline difference', () => {
    expect(headlineDifference(monthly, time, 'USD')).toBeNull();
  });

  test('the same key in another unit is never subtracted', () => {
    const asMoney: ComparableFacts = {
      headline: 'term',
      facts: [{ key: 'term', label: 'Time', unit: 'money', amount: '38' }],
    };
    expect(headlineDifference(time, asMoney, 'USD')).toBeNull();
  });
});
