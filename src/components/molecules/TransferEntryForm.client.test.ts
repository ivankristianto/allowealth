import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import {
  editTransfer,
  exchangeRateText,
  prefillTransfer,
  resetTransferMode,
  syncTransferTargets,
  transferCurrencies,
} from './TransferEntryForm.client';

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
        <input name="toAmount" />
        <div class="hidden" data-transfer-date><input name="transactionDate" type="date" /></div>
        <input name="notes" />
        <p class="hidden" data-transfer-error></p>
        <button type="submit">Transfer</button>
      </form>`;
    form = testWindow.document.querySelector('form') as unknown as HTMLFormElement;
  });

  afterEach(() => {
    if (realEvent) Object.defineProperty(globalThis, 'Event', realEvent);
    testWindow.close();
  });

  test('offers every other account, in any currency', () => {
    select('from').value = 'idr-bank';
    expect(syncTransferTargets(form)).toBe('IDR');
    expect(usableTargets()).toEqual(['usd-bank', 'fund', 'idr-wallet', 'card']);
  });

  test('clears a target that became the source', () => {
    select('from').value = 'idr-bank';
    select('to').value = 'card';
    select('from').value = 'card';
    syncTransferTargets(form);
    expect(select('to').value).toBe('');
  });

  test('a target in another currency makes the transfer an exchange', () => {
    select('from').value = 'usd-bank';
    syncTransferTargets(form);
    select('to').value = 'idr-bank';
    expect(transferCurrencies(form)).toEqual({ from: 'USD', to: 'IDR', isExchange: true });
    select('to').value = 'idr-wallet';
    select('from').value = 'idr-bank';
    expect(transferCurrencies(form)?.isExchange).toBe(false);
  });

  test('shows the rate both ways from the two amounts', () => {
    select('from').value = 'usd-bank';
    syncTransferTargets(form);
    select('to').value = 'idr-bank';
    (form.querySelector('input[name="amount"]') as HTMLInputElement).value = '1,000';
    (form.querySelector('input[name="toAmount"]') as HTMLInputElement).value = '16.300.000';
    expect(exchangeRateText(form)).toEqual(['1 USD = 16.300 IDR', '1 IDR = 0.0000613 USD']);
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
    expect(usableTargets()).toEqual(['usd-bank', 'fund', 'idr-bank', 'card']);
  });

  test('an account the form does not list leaves From empty rather than another account', () => {
    select('from').value = 'idr-bank';
    prefillTransfer(form, { fromAccountId: 'not-listed' });
    expect(select('from').value).toBe('');
  });

  describe('editing a transfer', () => {
    const transfer = {
      id: 'tx-1',
      type: 'transfer' as const,
      title: 'Rent share',
      amount: '250000',
      currency: 'IDR',
      account_id: 'idr-bank',
      account_name: 'IDR bank',
      to_account_id: 'idr-wallet',
      to_account_name: 'IDR wallet',
      transaction_date: '2026-05-04',
    };
    const field = (name: string) => form.querySelector(`input[name="${name}"]`) as HTMLInputElement;
    const dateField = () => form.querySelector('[data-transfer-date]') as HTMLElement;
    const error = () => form.querySelector('[data-transfer-error]') as HTMLElement;

    test('fills every field, shows the date, and goes back to a new transfer', () => {
      editTransfer(form, transfer);

      expect([select('from').value, select('to').value]).toEqual(['idr-bank', 'idr-wallet']);
      expect(field('amount').value).toBe('250.000');
      expect(field('toAmount').value).toBe('');
      expect(field('notes').value).toBe('Rent share');
      expect(field('transactionDate').value).toBe('2026-05-04');
      expect(dateField().classList.contains('hidden')).toBe(false);
      expect(error().classList.contains('hidden')).toBe(true);

      resetTransferMode(form);
      expect(dateField().classList.contains('hidden')).toBe(true);
      expect(form.dataset.transactionId).toBe('');
    });

    test('names an account the form cannot list', () => {
      editTransfer(form, { ...transfer, to_account_id: 'gone', to_account_name: 'Old savings' });

      expect(error().textContent).toContain('"Old savings" is not in the account list');
      expect(error().classList.contains('hidden')).toBe(false);
    });
  });
});
