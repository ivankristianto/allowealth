import { beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { accountActionEvent } from './AccountRowActions.client';

describe('accountActionEvent', () => {
  let document: Document;

  beforeEach(() => {
    document = new Window().document as unknown as Document;
  });

  function button(attributes: string): HTMLElement {
    document.body.innerHTML = `<button ${attributes}></button>`;
    return document.querySelector('button') as HTMLElement;
  }

  const common =
    'data-account-name="BCA" data-account-currency="USD" data-account-balance="1500.5"';

  it('opens the balance update with the account and its stored balance', () => {
    expect(accountActionEvent(button(`data-update-value-account="a1" ${common}`))).toEqual({
      name: 'open-account-update-value',
      detail: { id: 'a1', name: 'BCA', currency: 'USD', balance: 1500.5 },
    });
  });

  it('opens the edit form with category and owner', () => {
    const action = accountActionEvent(
      button(
        `data-edit-account="a1" ${common} data-account-type="bank_account" data-account-category-id="c1" data-account-category-name="Bank" data-account-owner-id="u1"`
      )
    );
    expect(action?.name).toBe('open-account-form');
    expect(action?.detail).toMatchObject({
      type: 'bank_account',
      categoryId: 'c1',
      categoryName: 'Bank',
      ownerId: 'u1',
    });
  });

  it('maps timeline and deactivate, and falls back to IDR for an unknown currency', () => {
    expect(accountActionEvent(button(`data-history-account="a1" ${common}`))?.name).toBe(
      'open-account-history'
    );
    const close = accountActionEvent(
      button('data-close-account="a1" data-account-currency="XYZ" data-account-type="Bank"')
    );
    expect(close).toEqual({
      name: 'open-account-close',
      detail: { id: 'a1', name: 'Account', currency: 'IDR', balance: 0, type: 'Bank' },
    });
  });

  it('ignores anything else', () => {
    expect(accountActionEvent(button('data-something="a1"'))).toBeNull();
  });
});
