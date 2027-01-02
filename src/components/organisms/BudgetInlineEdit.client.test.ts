import { afterAll, beforeAll, describe, expect, it } from 'bun:test';

let validateBudgetAmount: typeof import('./BudgetInlineEdit.client').validateBudgetAmount;
let matchesAmount: typeof import('./BudgetInlineEdit.client').matchesAmount;
let refusalReason: typeof import('./BudgetInlineEdit.client').refusalReason;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

beforeAll(async () => {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      addEventListener() {},
      querySelector() {
        return null;
      },
    },
  });

  ({ matchesAmount, refusalReason, validateBudgetAmount } =
    await import('./BudgetInlineEdit.client'));
});

// A plain value redefinition is read-only, which breaks later files that assign globalThis.document.
afterAll(() => {
  if (originalDocument) {
    Object.defineProperty(globalThis, 'document', originalDocument);
  } else {
    delete (globalThis as { document?: Document }).document;
  }
});

describe('validateBudgetAmount', () => {
  it('accepts positive integer and decimal amounts', () => {
    expect(validateBudgetAmount('5000000')).toEqual({ valid: true });
    expect(validateBudgetAmount('500.50')).toEqual({ valid: true });
  });

  it('rejects empty and whitespace-only input', () => {
    expect(validateBudgetAmount('')).toEqual({
      valid: false,
      error: 'Type an amount first. 0 is fine.',
    });
    expect(validateBudgetAmount('   ')).toEqual({
      valid: false,
      error: 'Type an amount first. 0 is fine.',
    });
  });

  it('accepts zero', () => {
    expect(validateBudgetAmount('0')).toEqual({ valid: true });
  });

  it('rejects negative values', () => {
    expect(validateBudgetAmount('-100')).toEqual({
      valid: false,
      error: 'The amount must be 0 or more.',
    });
  });

  it('rejects values that Number() does not parse cleanly', () => {
    expect(validateBudgetAmount('abc')).toEqual({
      valid: false,
      error: 'Type the amount in numbers.',
    });
    expect(validateBudgetAmount('100abc')).toEqual({
      valid: false,
      error: 'Type the amount in numbers.',
    });
    expect(validateBudgetAmount('1,000')).toEqual({
      valid: false,
      error: 'Type the amount in numbers.',
    });
  });
});

describe('validateBudgetAmount length', () => {
  it('stops at the digits the server stores', () => {
    expect(validateBudgetAmount('9'.repeat(15) + '.75')).toEqual({ valid: true });
    expect(validateBudgetAmount('9'.repeat(16))).toEqual({
      valid: false,
      error: 'Use 15 digits or fewer.',
    });
  });
});

describe('refusalReason', () => {
  it('reads the reason from an API refusal', async () => {
    const { errorResponse } = await import('@/lib/api-utils');
    const details = [{ message: 'Too precise' }];
    const validation = errorResponse('Validation failed', 400, 'VALIDATION_ERROR', details);
    expect(refusalReason(await validation.json())).toBe('Too precise');
    expect(refusalReason(await errorResponse('Budget not found', 404).json())).toBe(
      'Budget not found'
    );
  });

  it('has an answer when the server gives none', () => {
    expect(refusalReason(null)).toBe('The budget was not saved. Try again.');
  });
});

describe('matchesAmount', () => {
  it('compares values, not how they are written', () => {
    expect(matchesAmount('42.5', '42.50')).toBe(true);
    expect(matchesAmount('42.5', '42.51')).toBe(false);
  });

  it('does not take an empty field for zero', () => {
    expect(matchesAmount('', '0')).toBe(false);
    expect(matchesAmount('0', '0')).toBe(true);
  });
});
