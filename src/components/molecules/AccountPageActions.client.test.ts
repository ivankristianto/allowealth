import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

describe('AccountPageActions client', () => {
  const keys = ['window', 'document', 'Element', 'HTMLElement', 'HTMLDialogElement', 'CustomEvent'];
  const saved: Record<string, unknown> = {};
  let testWindow: Window;

  beforeEach(async () => {
    for (const key of keys) saved[key] = (globalThis as Record<string, unknown>)[key];
    testWindow = new Window();
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      HTMLDialogElement: testWindow.HTMLDialogElement,
      CustomEvent: testWindow.CustomEvent,
    });
    testWindow.document.body.innerHTML = `
      <button data-add-account-btn data-default-category-id="cat-1">Add</button>
      <button data-add-account-btn disabled id="add-disabled">Add</button>
      <button data-open-dialog="transfer">Transfer</button>
      <button data-open-dialog="transfer" disabled id="transfer-disabled">Transfer</button>
      <dialog id="transfer"></dialog>
    `;
    const { initAccountPageActions } = await import('./AccountPageActions.client');
    initAccountPageActions();
  });

  afterEach(() => {
    testWindow.happyDOM.abort();
    Object.assign(globalThis, saved);
  });

  const click = (selector: string) =>
    (document.querySelector(selector) as HTMLElement).dispatchEvent(
      new testWindow.MouseEvent('click', { bubbles: true }) as unknown as Event
    );

  it('asks for a new account form in the default category', () => {
    const details: unknown[] = [];
    document.addEventListener('open-account-form', (event) =>
      details.push((event as CustomEvent).detail)
    );
    click('[data-add-account-btn]:not([disabled])');
    click('#add-disabled');
    expect(details).toEqual([{ name: '', categoryId: 'cat-1', balance: '' }]);
  });

  it('opens the named dialog, but not from a disabled item', () => {
    const dialog = document.getElementById('transfer') as HTMLDialogElement;
    click('#transfer-disabled');
    expect(dialog.open).toBe(false);
    click('[data-open-dialog]:not([disabled])');
    expect(dialog.open).toBe(true);
  });
});
