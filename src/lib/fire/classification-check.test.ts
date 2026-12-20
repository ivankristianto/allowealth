import { describe, expect, test } from 'bun:test';
import type { FireCategory } from '@/lib/contracts/fire-analytics';
import { buildClassificationCheck, hasClassificationWork } from './classification-check';

function category(input: Partial<FireCategory> & { name: string }): FireCategory {
  return {
    category_id: input.name.toLowerCase().replace(/\s+/g, '-'),
    intent: 'consumption',
    tag: 'flexible',
    total: '1200000',
    monthly_average: '100000',
    pct_of_gross_expense: '5.00',
    ...input,
  };
}

const customAsset = { name: 'Valuables', is_system: false, is_liability: false };

describe('buildClassificationCheck', () => {
  test('flags everyday-spending categories that look paid back or take a large share', () => {
    const check = buildClassificationCheck(
      [
        category({ name: 'School Fees', pct_of_gross_expense: '20.00' }),
        category({ name: 'Groceries', pct_of_gross_expense: '19.99' }),
        category({ name: 'Office Reimbursement' }),
        category({ name: 'Titipan Keluarga' }),
        category({ name: 'Work Expenses' }),
        category({ name: 'Rent', intent: 'fixed_obligation', pct_of_gross_expense: '40.00' }),
        category({ name: 'Client Costs', intent: 'pass_through' }),
        category({ name: 'Uncategorized', category_id: null, pct_of_gross_expense: '30.00' }),
      ],
      []
    );

    expect(check.categories.map((row) => [row.name, row.reason])).toEqual([
      ['School Fees', 'share'],
      ['Office Reimbursement', 'name'],
      ['Titipan Keluarga', 'name'],
      ['Work Expenses', 'name'],
    ]);
  });

  test('leaves out a deleted category that still has spend in the range', () => {
    const check = buildClassificationCheck(
      [category({ name: 'Old Reimbursements' }), category({ name: 'Work Expenses' })],
      [],
      { activeCategoryIds: new Set(['work-expenses']) }
    );
    expect(check.categories.map((row) => row.name)).toEqual(['Work Expenses']);
  });

  test('does not read a word inside another as a match', () => {
    const check = buildClassificationCheck([category({ name: 'Workshop Supplies' })], []);
    expect(hasClassificationWork(check)).toBe(false);
  });

  test('leaves out rows kept as they are while they keep that classification', () => {
    const base = { currency: 'IDR' as const, balance: '1000000' };
    const check = buildClassificationCheck(
      [
        category({ name: 'Groceries', pct_of_gross_expense: '30.00' }),
        category({ name: 'School Fees', pct_of_gross_expense: '25.00' }),
      ],
      [
        { ...base, id: 'car', name: 'Car', type: 'other', category: customAsset },
        { ...base, id: 'coins', name: 'Coins', type: 'other', category: customAsset },
      ],
      {
        reviewed: new Set([
          'category:groceries:consumption',
          'account:car:other',
          'category:school-fees:fixed_obligation',
        ]),
      }
    );

    expect(check.categories.map((row) => row.name)).toEqual(['School Fees']);
    expect(check.accounts.map((row) => row.id)).toEqual(['coins']);
  });

  test('lists other accounts only where an explicit type can be saved', () => {
    const base = { currency: 'IDR' as const, balance: '1000000' };
    const check = buildClassificationCheck(
      [],
      [
        { ...base, id: 'a', name: 'Coins', type: 'other', category: customAsset },
        { ...base, id: 'b', name: 'Unfiled', type: 'other', category: null },
        {
          ...base,
          id: 'c',
          name: 'Private Loan',
          type: 'other',
          category: { name: 'Owed', is_system: false, is_liability: true },
        },
        { ...base, id: 'd', name: 'Bullion', type: 'gold', category: customAsset },
      ]
    );

    expect(check.accounts.map((row) => row.id)).toEqual(['a', 'b']);
    expect(hasClassificationWork(check)).toBe(true);
  });
});
