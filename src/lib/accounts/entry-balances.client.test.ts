import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { getWorkspaceToday } from '@/lib/utils/workspace-time.client';
import {
  forgetSameDayChoices,
  syncSameDayBalances,
  watchForms,
  type AnsweredForm,
  type SideAccount,
} from './entry-balances.client';

const TODAY = '2030-07-08';
const row = (side: string) =>
  `<label data-balance-side="${side}"><input type="checkbox" /><span data-balance-label></span></label>`;
const bank = (recordedOn: string | null): SideAccount => ({
  side: 'from',
  id: 'bank',
  name: 'Bank',
  recordedOn,
  isCard: false,
});
const card = (recordedOn: string | null, id = 'card'): SideAccount => ({
  side: 'to',
  id,
  name: 'Visa',
  recordedOn,
  isCard: true,
});

const answeredSides = (form: HTMLFormElement) => (form as AnsweredForm).includedIn;

describe('balances entered the same day', () => {
  let page: Window;
  let form: HTMLFormElement;
  const box = (side: string) =>
    form.querySelector<HTMLInputElement>(`[data-balance-side="${side}"] input`)!;
  const group = () => form.querySelector<HTMLElement>('[data-same-day-balances]')!;
  const note = () => form.querySelector<HTMLElement>('[data-balance-counted]')!;
  const sync = (...accounts: SideAccount[]) =>
    syncSameDayBalances(form, accounts, { day: TODAY, canChoose: true });

  beforeEach(() => {
    page = new Window();
    page.document.body.innerHTML = `<form><fieldset data-same-day-balances hidden>${row('from')}${row('to')}</fieldset><p data-balance-counted hidden></p></form>`;
    form = page.document.querySelector('form') as unknown as HTMLFormElement;
  });
  afterEach(() => page.close());

  test('asks nothing and sends nothing when both balances are older', () => {
    sync(bank('2030-07-01'), card(null));
    expect(group().hidden).toBe(true);
    expect(answeredSides(form)).toBeUndefined();
  });

  test('asks only about the account entered today and assumes the money moves it', () => {
    sync(bank('2030-07-01'), card(TODAY));
    expect(group().hidden).toBe(false);
    expect(group().textContent?.trim()).toBe('Visa already includes it');
    expect(answeredSides(form)).toEqual([]);
    box('to').checked = true;
    sync(bank('2030-07-01'), card(TODAY));
    expect(answeredSides(form)).toEqual(['to']);
  });

  test('keeps a tick for the same account and drops it for another or a new entry', () => {
    sync(card(TODAY));
    box('to').checked = true;
    sync(card(TODAY));
    expect(box('to').checked).toBe(true);
    sync(card(TODAY, 'other-card'));
    expect(box('to').checked).toBe(false);
    box('to').checked = true;
    forgetSameDayChoices(form);
    sync(card(TODAY, 'other-card'));
    expect(box('to').checked).toBe(false);
  });

  test('says when a later balance already includes a card payment', () => {
    sync(card('2030-07-20'));
    expect(group().hidden).toBe(true);
    expect(note().textContent).toBe(
      'What you owe on Visa stays the same: the balance you entered for 20 July 2030 already includes this.'
    );
    sync(card(TODAY));
    expect(note().hidden).toBe(true);
  });
});

describe('watched forms', () => {
  const realFetch = globalThis.fetch;
  const realGlobals = {
    document: globalThis.document,
    Event: globalThis.Event,
    MutationObserver: globalThis.MutationObserver,
  };
  let page: Window;
  let drawer: HTMLElement;
  const today = getWorkspaceToday();
  const option = (id: string, recordedOn = '', isCard = false) =>
    `<option value="${id}" ${isCard ? 'data-card="true"' : ''} data-balance-recorded-on="${recordedOn}">${id}</option>`;
  const question = (sides: string[]) =>
    `<fieldset data-same-day-balances hidden>${sides.map(row).join('')}</fieldset><p data-balance-counted hidden></p>`;
  const find = <T extends Element>(selector: string) => drawer.querySelector(selector) as T;
  const fire = (element: Element, name = 'change') =>
    element.dispatchEvent(new page.Event(name, { bubbles: true }) as unknown as Event);
  const visibleNote = (form: Element) => {
    const note = form.querySelector('[data-balance-counted]') as HTMLElement;
    return note.hidden ? '' : note.textContent;
  };

  beforeEach(() => {
    page = new Window();
    Object.assign(globalThis, {
      document: page.document,
      Event: page.Event,
      MutationObserver: page.MutationObserver,
    });
    const accounts = [
      option('bank', '2030-01-01'),
      option('wallet'),
      option('visa', today, true),
      option('late', '2030-01-02', true),
    ].join('');
    page.document.body.innerHTML = `<div id="drawer">
      <form id="transfer" data-transfer-form data-mode="create">
        <select data-transfer-from-select>${accounts}</select>
        <select data-transfer-to-select>${accounts}</select>
        <input name="transactionDate" />
        ${question(['from', 'to'])}
      </form>
      <form id="income" data-transaction-form data-type="income" data-mode="create">
        <select name="account_id">${option('visa', today, true)}${option('wallet')}</select>
        <input name="transaction_date" value="${today}" />
        <template data-entry-account-choices>${accounts}</template>
        <p data-card-refund-note hidden></p>
        ${question(['from'])}
      </form>
      <dialog><form id="pay" data-card-bill-pay-form>
        <select data-card-bill-from>${option('wallet')}</select>
        ${question(['from', 'to'])}
      </form></dialog></div>`;
    drawer = page.document.querySelector('#drawer') as unknown as HTMLElement;
  });
  afterEach(() => {
    Object.assign(globalThis, { fetch: realFetch, ...realGlobals });
    page.close();
  });

  const editTo = async (
    target: string,
    answer: { ok: boolean; alreadyIncludedIn?: string[]; toAccountId?: string }
  ) => {
    globalThis.fetch = (async () =>
      Response.json(
        {
          data: {
            fromAccountId: 'bank',
            toAccountId: answer.toAccountId ?? 'late',
            transactionDate: '2029-12-20',
            alreadyIncludedIn: answer.alreadyIncludedIn ?? [],
          },
        },
        { status: answer.ok ? 200 : 500 }
      )) as unknown as typeof fetch;
    const form = find<HTMLFormElement>('#transfer');
    form.dataset.mode = 'edit';
    form.dataset.transactionId = 't-1';
    find<HTMLInputElement>('[name="transactionDate"]').value = '2029-12-20';
    find<HTMLSelectElement>('[data-transfer-from-select]').value = 'bank';
    find<HTMLSelectElement>('[data-transfer-to-select]').value = target;
    watchForms();
    await new Promise((resolve) => setTimeout(resolve, 5));
    return form;
  };

  test('a new transfer asks about today, and a tick reaches the saved answer', () => {
    watchForms();
    watchForms();
    const form = find<HTMLFormElement>('#transfer');
    find<HTMLSelectElement>('[data-transfer-from-select]').value = 'wallet';
    find<HTMLSelectElement>('[data-transfer-to-select]').value = 'visa';
    fire(form);
    expect(answeredSides(form)).toEqual([]);
    const tick = form.querySelector('[data-balance-side="to"] input') as HTMLInputElement;
    tick.checked = true;
    fire(tick);
    expect(answeredSides(form)).toEqual(['to']);
    fire(form, 'form:reset-state-changed');
    fire(form);
    expect(answeredSides(form)).toEqual([]);
  });

  test('an edit keeps the answer with its card', async () => {
    const form = await editTo('late', { ok: true });
    expect(visibleNote(form)).toBe('');
  });

  test('an edit that moves a payment to another card says what stays', async () => {
    const form = await editTo('late', { ok: true, toAccountId: 'other-card' });
    expect(visibleNote(form)).toContain('What you owe on late stays the same');
    expect(answeredSides(form)).toEqual(['to']);
  });

  test('a failed check is mentioned for a card only', async () => {
    const form = await editTo('wallet', { ok: false });
    expect(visibleNote(form)).toBe('');
    find<HTMLSelectElement>('[data-transfer-to-select]').value = 'late';
    fire(form);
    expect(visibleNote(form)).toContain('Could not check');
    expect(answeredSides(form)).toBeUndefined();
  });

  test('a refund lists cards last, keeps the choice and asks', () => {
    const select = find<HTMLSelectElement>('#income select');
    select.value = 'visa';
    watchForms();
    expect(Array.from(select.options).map(({ value }) => value)).toEqual(['wallet', 'visa']);
    expect(select.value).toBe('visa');
    expect(find<HTMLElement>('[data-card-refund-note]').hidden).toBe(false);
    expect(answeredSides(find<HTMLFormElement>('#income'))).toEqual([]);
    select.value = 'wallet';
    fire(select);
    expect(find<HTMLElement>('[data-card-refund-note]').hidden).toBe(true);
    expect(answeredSides(find<HTMLFormElement>('#income'))).toBeUndefined();
  });

  test('a new income does not start on a card that nobody chose', () => {
    const form = find<HTMLFormElement>('#income');
    const select = find<HTMLSelectElement>('#income select');
    select.value = 'wallet';
    watchForms();
    select.value = 'visa';
    fire(form, 'form:reset-state-changed');
    expect(select.value).toBe('wallet');

    select.value = 'visa';
    fire(select);
    fire(form, 'form:reset-state-changed');
    expect(select.value).toBe('visa');
  });

  test('Pay asks about each bill anew', async () => {
    const form = find<HTMLFormElement>('#pay');
    const openBill = async (amount: string) => {
      const bill = { accountId: 'visa', accountName: 'Visa', balanceRecordedOn: today, amount };
      form.dataset.bill = JSON.stringify(bill);
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
    await openBill('1');
    watchForms();
    const tick = form.querySelector('[data-balance-side="to"] input') as HTMLInputElement;
    tick.checked = true;
    fire(tick);
    expect(answeredSides(form)).toEqual(['to']);
    fire(find('dialog'), 'close');
    await openBill('2');
    expect(answeredSides(form)).toEqual([]);
  });
});
