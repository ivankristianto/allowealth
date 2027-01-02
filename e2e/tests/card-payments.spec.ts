import { test, expect } from './test.fixture';
import type { APIRequestContext, Page } from '@playwright/test';
import { createAccountViaAPI, createCategoryViaAPI, generateTestId } from '../helpers';
import { E2E_BASE_URL } from '../helpers/server-url';

async function balanceOf(request: APIRequestContext, id: string): Promise<number> {
  const response = await request.get(`${E2E_BASE_URL}/api/accounts/${id}`);
  const { data } = (await response.json()) as { data: { balance: string } };
  return Number(data.balance);
}

async function createPair(request: APIRequestContext) {
  const runId = generateTestId();
  const names = { bank: `E2E Bank ${runId}`, card: `E2E Card ${runId}` };
  const bank = await createAccountViaAPI(request, {
    name: names.bank,
    type: 'bank_account',
    balance: 900000,
  });
  const card = await createAccountViaAPI(request, {
    name: names.card,
    type: 'credit_card',
    balance: 500000,
  });
  return { bank: { ...bank, name: names.bank }, card: { ...card, name: names.card } };
}

const openDrawer = (page: Page, detail: object) =>
  page.evaluate(
    (given) =>
      document.dispatchEvent(new CustomEvent('open-transaction-drawer', { detail: given })),
    detail
  );

test.describe('Credit card payments and refunds', () => {
  test('asks about a balance entered today and moves only what was not in it @mobile', async ({
    page,
    request,
  }) => {
    const { bank, card } = await createPair(request);
    await page.goto('/dashboard');
    await page.waitForLoadState('load');
    await openDrawer(page, { type: 'transfer', fromAccountId: bank.id, toAccountId: card.id });

    const form = page.getByTestId('transfer-form');
    await expect(form.getByTestId('same-day-balances')).toBeVisible();
    await form.getByTestId('transfer-submit-btn').click();
    await expect(form.getByRole('alert')).toHaveText('Enter an amount above zero.');

    await form.getByTestId('transfer-amount-input').fill('200000');
    await form.getByLabel(`${bank.name} already includes it`).check();
    await form.getByTestId('transfer-submit-btn').click();
    await expect(page.getByText('Transfer saved').first()).toBeVisible();

    expect(await balanceOf(request, bank.id)).toBe(900000);
    expect(await balanceOf(request, card.id)).toBe(300000);
  });

  test('a forgotten tick can be added by editing the payment @mobile', async ({
    page,
    request,
  }) => {
    const { bank, card } = await createPair(request);
    await page.goto('/dashboard');
    await page.waitForLoadState('load');
    await openDrawer(page, { type: 'transfer', fromAccountId: bank.id, toAccountId: card.id });
    const form = page.getByTestId('transfer-form');
    await form.getByTestId('transfer-amount-input').fill('200000');
    await form.getByTestId('transfer-submit-btn').click();
    await expect(page.getByText('Transfer saved').first()).toBeVisible();
    expect(await balanceOf(request, card.id)).toBe(300000);

    await page.goto(`/accounts/${card.id}`);
    await page.locator('[data-row-open]').first().click();
    await page.locator('[data-row-details]:visible [data-edit-transaction]').click();
    const answer = form.getByLabel(`${card.name} already includes it`);
    await expect(answer).not.toBeChecked();
    await answer.check();
    await form.getByTestId('transfer-submit-btn').click();
    await expect(page.getByText('Transfer updated').first()).toBeVisible();
    await expect.poll(() => balanceOf(request, card.id)).toBe(500000);
    expect(await balanceOf(request, bank.id)).toBe(700000);
  });

  test('records money back on a card from the Income form @mobile', async ({ page, request }) => {
    const { card } = await createPair(request);
    const category = await createCategoryViaAPI(request, {
      name: `E2E Refund ${generateTestId()}`,
      type: 'income',
    });
    await page.goto('/dashboard');
    await page.waitForLoadState('load');
    await openDrawer(page, { type: 'income' });

    const form = page.locator('#drawer-form-income');
    await expect(form.getByTestId('card-refund-note')).toBeHidden();
    await form.getByTestId('transaction-account-select').selectOption(card.id);
    await expect(form.getByTestId('card-refund-note')).toBeVisible();
    await expect(form.getByLabel(`${card.name} already includes it`)).not.toBeChecked();

    await form.getByTestId('transaction-amount-input').fill('50000');
    await form.getByTestId('transaction-description-input').fill('Returned shoes');
    const chip = form.locator(`[data-category-chip="${category.id}"]`);
    if (!(await chip.isVisible())) await form.locator('[data-category-toggle]').click();
    await chip.click();
    await form.getByTestId('transaction-submit-btn').click();
    await expect(page.getByText('Income saved').first()).toBeVisible();

    expect(await balanceOf(request, card.id)).toBe(450000);
  });
});
