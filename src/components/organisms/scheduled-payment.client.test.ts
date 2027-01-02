import { describe, expect, mock, test } from 'bun:test';
import * as realCsrf from '@/lib/csrf-client';
import type { OpenPayment } from '@/lib/contracts/schedule';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';

const sent: unknown[] = [];
const csrfFetch = mock(async (_url: string, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  return new Response('{}', { status: 201 });
});
mockModuleForFile('@/lib/csrf-client', realCsrf, () => ({ csrfFetch }));
const { fillPaymentForm, submitPayment } = await import('./scheduled-payment.client');

const html = `
  <form data-payment-form>
    <input type="hidden" name="account_id" />
    <input type="hidden" name="month" />
    <input type="hidden" name="currency" />
    <input name="amount" />
    <input name="date" />
    <select name="landing_account_id"><option value="acc-landing" data-currency="IDR">Bank</option></select>
    <select name="category_id"><option value="cat-income">Interest</option></select>
    <p data-payment-error></p>
    <button type="submit">Record</button>
  </form>`;

const payment = {
  account_id: 'acc-bond',
  currency: 'IDR',
  month: '2027-04',
  amount: '600000.25',
  default_date: '2027-04-15',
  landing_account: { id: 'acc-landing' },
  category: { id: 'cat-income' },
} as unknown as OpenPayment;

describe('record payment form', () => {
  const dom = useHappyDom(html);

  test('the amount shows grouped and is recorded at full precision', async () => {
    const form = dom.window().document.querySelector('form') as unknown as HTMLFormElement;
    fillPaymentForm(form, payment);
    const amount = form.elements.namedItem('amount') as HTMLInputElement;
    expect(amount.value).toBe('600.000,25');

    expect(await submitPayment(form)).toBe(true);
    expect(sent.at(-1)).toMatchObject({ amount: '600000.25', account_id: 'acc-bond' });
  });
});
