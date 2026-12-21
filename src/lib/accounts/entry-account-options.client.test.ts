import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { showEntryAccounts } from './entry-account-options.client';

describe('showEntryAccounts', () => {
  let testWindow: Window;
  let select: HTMLSelectElement;

  beforeEach(() => {
    testWindow = new Window({ url: 'http://localhost/' });
    testWindow.document.body.innerHTML = `
      <select data-entry-account-template="choices">
        <option value="">Select account</option>
        <option value="bank">Bank</option>
      </select>
      <template id="choices">
        <option value="bank" data-entry-types="expense income">Bank</option>
        <option value="card" data-entry-types="expense">Card</option>
        <option value="bond" data-entry-types="">Bond</option>
      </template>`;
    select = testWindow.document.querySelector('select') as unknown as HTMLSelectElement;
  });

  afterEach(() => testWindow.close());

  const values = () => Array.from(select.options).map((option) => option.value);

  test('lists only the accounts the entry type can use', () => {
    showEntryAccounts(select, 'expense');
    expect(values()).toEqual(['', 'bank', 'card']);

    showEntryAccounts(select, 'income');
    expect(values()).toEqual(['', 'bank']);
  });

  test('keeps an edited record on its current account', () => {
    showEntryAccounts(select, 'expense', 'bond');
    expect(values()).toEqual(['', 'bank', 'card', 'bond']);
    expect(select.value).toBe('bond');
  });

  test('drops a choice the new entry type cannot use', () => {
    showEntryAccounts(select, 'expense');
    select.value = 'card';
    showEntryAccounts(select, 'income');
    expect(select.value).toBe('');
  });
});
