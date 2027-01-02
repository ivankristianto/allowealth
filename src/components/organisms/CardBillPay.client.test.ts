import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as realCsrf from '@/lib/csrf-client';
import * as realLifecycle from '@/lib/page-lifecycle.client';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';

type Answer = (response: Response | Error) => void;
const sent: Array<{ key: string; answer: Answer }> = [];
let init: (signal: AbortSignal) => void = () => {};

mockModuleForFile('@/lib/csrf-client', realCsrf, () => ({
  csrfFetch: mock(
    (_url: string, request: { headers: Record<string, string> }) =>
      new Promise<Response>((resolve, reject) => {
        sent.push({
          key: request.headers['Idempotency-Key'],
          answer: (result) => (result instanceof Error ? reject(result) : resolve(result)),
        });
      })
  ),
}));
mockModuleForFile('@/lib/page-lifecycle.client', realLifecycle, () => ({
  onPageReady: (setup: typeof init) => (init = setup),
}));
mockModuleForFile('@/lib/accounts/start-entry-balances.client', {}, () => ({}));
await import('./CardBillPay.client');

const bill = JSON.stringify({
  accountId: 'card',
  accountName: 'Card',
  currency: 'IDR',
  statementDate: '2027-04-17',
  dueDate: '2027-05-02',
  remaining: '50000',
});

const html = `
  <button data-pay-card-bill='${bill}'>Pay</button>
  <dialog id="card-bill-pay-modal">
    <form data-card-bill-pay-form>
      <input type="hidden" name="toAccountId" />
      <input type="hidden" name="cardStatementDate" />
      <select name="fromAccountId" data-card-bill-from>
        <option value="bank" data-currency="IDR">Bank</option>
      </select>
      <input name="amount" />
      <div data-card-bill-error hidden></div>
      <button type="button" data-card-bill-cancel>Cancel</button>
      <button type="submit">Record payment</button>
    </form>
  </dialog>`;

describe('pay card bill', () => {
  const dom = useHappyDom(html);
  const find = (selector: string) =>
    dom.window().document.querySelector(selector) as unknown as HTMLElement;
  const openBill = () => find('[data-pay-card-bill]').click();
  const pay = () => find('button[type="submit"]').click();
  const isOpen = () => (find('dialog') as HTMLDialogElement).open;
  const answer = async (index: number, response: Response | Error) => {
    sent[index].answer(response);
    await Bun.sleep(0);
  };
  const saved = () => Response.json({ success: true }, { status: 201 });

  beforeEach(() => {
    sent.length = 0;
    find('form').scrollIntoView = () => {};
    find('[data-card-bill-error]').scrollIntoView = () => {};
    init(new AbortController().signal);
  });

  test('a retry after a lost response repeats the key, and the next payment gets a new one', async () => {
    openBill();
    pay();
    pay();
    expect(sent).toHaveLength(1);
    await answer(0, new TypeError('Load failed'));
    expect(find('[data-card-bill-error]').textContent).toBe('Network error. Please try again.');

    pay();
    await answer(1, saved());
    expect(isOpen()).toBe(false);
    openBill();
    pay();

    expect(sent[1].key).toBe(sent[0].key);
    expect(sent[2].key).not.toBe(sent[0].key);
  });

  test('closing after a lost response refreshes the page, which may show the bill as paid', async () => {
    const refreshed = mock(() => {});
    dom.window().document.addEventListener('transactions-changed', refreshed);
    openBill();
    pay();
    await answer(0, new TypeError('Load failed'));
    expect(refreshed).not.toHaveBeenCalled();

    find('[data-card-bill-cancel]').click();
    await Bun.sleep(0);
    expect(refreshed).toHaveBeenCalledTimes(1);
  });

  test('an answer that arrives after closing leaves the next payment open', async () => {
    openBill();
    pay();
    find('[data-card-bill-cancel]').click();
    openBill();
    await answer(0, saved());

    expect(isOpen()).toBe(true);
    pay();
    expect(sent[1].key).not.toBe(sent[0].key);
  });
});
