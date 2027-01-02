import { describe, it, expect } from 'bun:test';
import { parse } from 'valibot';
import { handleListAccounts, listCategoriesSchema, listAccountsSchema } from './accounts';
import type { ToolContext } from './types';

describe('tool schemas', () => {
  it('should validate list_categories input', () => {
    expect(() => parse(listCategoriesSchema, {})).not.toThrow();
    expect(() => parse(listCategoriesSchema, { type: 'expense' })).not.toThrow();
    expect(() => parse(listCategoriesSchema, { type: 'income' })).not.toThrow();
    expect(() => parse(listCategoriesSchema, { type: 'invalid' })).toThrow();
  });

  it('should validate list_accounts input', () => {
    expect(() => parse(listAccountsSchema, {})).not.toThrow();
  });
});

describe('list_accounts', () => {
  it('names the face value and price of a bond, and only what is known', async () => {
    const account = (id: string, type: string) => ({
      id,
      name: id,
      type,
      currency: 'USD',
      balance: '37400',
    });
    const terms = (purchase_price: string | null) => ({
      instrument_group: 'government_bond',
      principal: '40000',
      purchase_price,
    });
    const ctx = {
      auth: { workspaceId: 'ws' },
      services: {
        account: {
          findAll: async () => [
            account('priced', 'bond'),
            account('unpriced', 'bond'),
            account('bank', 'bank_account'),
          ],
        },
        schedule: {
          bondTerms: async () =>
            new Map([
              ['priced', terms('38800')],
              ['unpriced', terms(null)],
            ]),
        },
      },
    } as unknown as ToolContext;

    const [content] = (await handleListAccounts({}, ctx)).content;
    const base = { currency: 'USD', balance: '37400' };
    expect(JSON.parse(content!.text).accounts).toEqual([
      { name: 'priced', type: 'bond', ...base, face_value: '40000', purchase_price: '38800' },
      { name: 'unpriced', type: 'bond', ...base, face_value: '40000' },
      { name: 'bank', type: 'bank_account', ...base },
    ]);
  });
});
