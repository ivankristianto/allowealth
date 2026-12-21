import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { prefillTransfer, syncTransferTargets } from './TransferEntryForm.client';

const options = `
  <option value="usd-bank" data-currency="USD" data-liquid="true">USD bank</option>
  <option value="fund" data-currency="IDR" data-liquid="false">Fund</option>
  <option value="idr-bank" data-currency="IDR" data-liquid="true">IDR bank</option>
  <option value="idr-wallet" data-currency="IDR" data-liquid="true">IDR wallet</option>
  <option value="card" data-currency="IDR" data-liquid="false">Card</option>`;

describe('transfer form', () => {
  let testWindow: Window;
  let form: HTMLFormElement;
  const realEvent = Object.getOwnPropertyDescriptor(globalThis, 'Event');
  const select = (name: string) =>
    form.querySelector(`[data-transfer-${name}-select]`) as HTMLSelectElement;
  const usableTargets = () =>
    Array.from(select('to').options)
      .filter((option) => option.value && !option.disabled)
      .map((option) => option.value);

  beforeEach(() => {
    testWindow = new Window({ url: 'http://localhost/' });
    Object.defineProperty(globalThis, 'Event', {
      value: testWindow.Event,
      configurable: true,
      writable: true,
    });
    testWindow.document.body.innerHTML = `
      <form data-transfer-form>
        <select data-transfer-from-select>${options}</select>
        <select data-transfer-to-select><option value="">Select account</option>${options}</select>
        <input name="amount" />
      </form>`;
    form = testWindow.document.querySelector('form') as unknown as HTMLFormElement;
  });

  afterEach(() => {
    if (realEvent) Object.defineProperty(globalThis, 'Event', realEvent);
    testWindow.close();
  });

  test('offers only other accounts in the source currency', () => {
    select('from').value = 'idr-bank';
    expect(syncTransferTargets(form)).toBe('IDR');
    expect(usableTargets()).toEqual(['fund', 'idr-wallet', 'card']);
  });

  test('clears a target that no longer fits the source', () => {
    select('from').value = 'idr-bank';
    select('to').value = 'card';
    select('from').value = 'usd-bank';
    syncTransferTargets(form);
    expect(select('to').value).toBe('');
  });

  test('paying a card picks a same-currency cash or bank account as the source', () => {
    select('from').value = 'usd-bank';
    prefillTransfer(form, { toAccountId: 'card' });
    expect(select('from').value).toBe('idr-bank');
    expect(select('to').value).toBe('card');
  });

  test('a transfer from an account starts from it and keeps the target open', () => {
    prefillTransfer(form, { fromAccountId: 'idr-wallet' });
    expect(select('from').value).toBe('idr-wallet');
    expect(select('to').value).toBe('');
    expect(usableTargets()).toEqual(['fund', 'idr-bank', 'card']);
  });

  test('an account the form does not list leaves From empty rather than another account', () => {
    select('from').value = 'idr-bank';
    prefillTransfer(form, { fromAccountId: 'not-listed' });
    expect(select('from').value).toBe('');
  });
});
