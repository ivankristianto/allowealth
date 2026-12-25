import { test, expect } from './test.fixture';
import type { Locator, Page } from '@playwright/test';
import {
  TEST_AMOUNTS,
  generateTestId,
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  setBudgetViaAPI,
} from '../helpers';

interface NamedRecord {
  id: string;
  name: string;
}

const today = () => new Date().toISOString().split('T')[0];

function transactionCard(page: Page, title: string): Locator {
  return page.locator('[data-transaction-card]', { hasText: title });
}

function loseNextResponse(page: Page, url: string): Promise<unknown> {
  return page.route(
    url,
    async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    },
    { times: 1 }
  );
}

/** Desktop rows show Edit and Delete on hover. */
function rowAction(card: Locator, action: 'edit' | 'delete'): Locator {
  return card.locator(`[data-row-actions] [data-${action}-transaction]`);
}

// Every test works on categories and an account this file creates, so the seed's names and
// order don't matter.
test.describe('Money flows', () => {
  let expenseCategory: NamedRecord;
  let incomeCategory: NamedRecord;
  let account: NamedRecord;

  test.beforeAll(async ({ request }) => {
    const runId = generateTestId();
    const names = {
      expense: `E2E Spend ${runId}`,
      income: `E2E Earn ${runId}`,
      account: `E2E Wallet ${runId}`,
    };

    expenseCategory = {
      name: names.expense,
      ...(await createCategoryViaAPI(request, { name: names.expense, type: 'expense' })),
    };
    incomeCategory = {
      name: names.income,
      ...(await createCategoryViaAPI(request, { name: names.income, type: 'income' })),
    };
    account = {
      name: names.account,
      ...(await createAccountViaAPI(request, {
        name: names.account,
        type: 'bank_account',
        balance: TEST_AMOUNTS.LARGE_INCOME,
      })),
    };
  });

  test('add an expense and see it on transactions, dashboard and reports @mobile', async ({
    page,
    dashboardPage,
    addTransactionPage,
    reportsPage,
  }) => {
    const title = `E2E Expense ${generateTestId()}`;
    const amount = TEST_AMOUNTS.MEDIUM_EXPENSE;

    await dashboardPage.gotoDashboard();
    const dashboardBefore = await dashboardPage.getTotalExpenses();
    await reportsPage.goto();
    const reportsBefore = await reportsPage.getTotalExpenses();

    await addTransactionPage.gotoAddTransaction('expense');
    const form = page.getByTestId('transaction-form').filter({ visible: true });
    const date = form.getByTestId('transaction-date-input');
    const custom = form.getByTestId('transaction-date-custom');
    await expect(date).toHaveAccessibleName('Date Other');
    await form.getByRole('button', { name: 'Yesterday', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await expect(date).toHaveCSS('opacity', '1');
    await expect(custom).toHaveCSS('outline-style', 'solid');
    await date.fill('2025-01-01');
    await expect(date).toHaveAccessibleName('Date 01 Jan');
    await expect(custom).not.toHaveAttribute('aria-pressed');

    await addTransactionPage.fillForm({
      type: 'expense',
      amount,
      categoryName: expenseCategory.name,
      accountName: account.name,
      description: title,
      date: today(),
    });
    await date.focus();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await expect(date).toHaveValue('');
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect(date).toHaveAccessibleDescription('Date is required');
    await expect(form.getByTestId('transaction-date-error')).toBeVisible();
    await expect(form.getByTestId('transaction-date-error')).toHaveText('Date is required');
    await expect(form.getByTestId('transaction-submit-btn')).toBeDisabled();
    await form.getByRole('button', { name: 'Today', exact: true }).press('Enter');
    await expect(date).not.toHaveAccessibleDescription('Date is required');
    await expect(form.getByTestId('transaction-submit-btn')).toBeEnabled();
    await addTransactionPage.submit();

    await page.goto(`/transactions?type=expense&search=${encodeURIComponent(title)}`);
    await expect(transactionCard(page, title)).toBeVisible();

    await dashboardPage.gotoDashboard();
    expect(await dashboardPage.getTotalExpenses()).toBe(dashboardBefore + amount);

    await reportsPage.goto();
    expect(await reportsPage.getTotalExpenses()).toBe(reportsBefore + amount);
  });

  test('save again after a lost response without a second expense @mobile', async ({
    page,
    request,
    addTransactionPage,
  }) => {
    const title = `E2E Retry ${generateTestId()}`;
    const savedTitles = async () => {
      const response = await request.get(
        `/api/transactions?search=${encodeURIComponent(title)}&limit=10`
      );
      const { data } = await response.json();
      return data.transactions.map((saved: { description: string }) => saved.description).sort();
    };
    const expense = {
      type: 'expense' as const,
      amount: TEST_AMOUNTS.SMALL_EXPENSE,
      categoryName: expenseCategory.name,
      accountName: account.name,
      date: today(),
    };

    await addTransactionPage.gotoAddTransaction('expense');
    const form = page.locator('#drawer-form-expense');
    const save = form.getByTestId('transaction-submit-btn');
    const description = form.getByTestId('transaction-description-input');

    await addTransactionPage.fillForm({ ...expense, description: title });
    await loseNextResponse(page, '**/api/transactions');
    await save.click();
    await expect(form.getByText('Network error. Please try again.')).toBeVisible();
    await addTransactionPage.submit();
    await expect(description).toHaveValue('');
    expect(await savedTitles()).toEqual([title]);

    await addTransactionPage.fillAndSubmit({ ...expense, description: title });
    expect(await savedTitles()).toEqual([title, title]);

    const first = `${title} first`;
    await addTransactionPage.fillForm({ ...expense, description: first });
    await loseNextResponse(page, '**/api/transactions');
    await save.click();
    await expect(form.getByText('Network error. Please try again.')).toBeVisible();
    await description.fill(`${title} edited`);
    await save.click();
    await expect(form.getByText('already saved with different details')).toBeVisible();
    await expect(description).toHaveValue(`${title} edited`);
    await form.getByRole('button', { name: 'Open saved entry' }).click();
    await expect(page.locator('#transaction-drawer')).toContainText('Edit Expense');
    await expect(description).toHaveValue(first);
    const corrected = `${first} corrected`;
    await description.fill(corrected);
    await save.click();
    await expect(page.locator('#transaction-drawer')).toBeHidden();
    expect(await savedTitles()).toEqual([title, title, corrected]);

    const next = `${title} next`;
    await addTransactionPage.gotoAddTransaction('expense');
    await addTransactionPage.fillAndSubmit({ ...expense, description: next });
    expect(await savedTitles()).toEqual([title, title, corrected, next]);
  });

  test('transfer again after a lost response without moving the money twice @mobile', async ({
    page,
    request,
    addTransactionPage,
  }) => {
    const testId = generateTestId();
    const accountNamed = async (name: string, balance: number) => ({
      name,
      ...(await createAccountViaAPI(request, { name, type: 'bank_account', balance })),
    });
    const source = await accountNamed(`E2E Retry From ${testId}`, 100000);
    const target = await accountNamed(`E2E Retry To ${testId}`, 0);
    const balances = async () => {
      const read = async ({ id }: NamedRecord) =>
        Number((await (await request.get(`/api/accounts/${id}`)).json()).data.balance);
      return [await read(source), await read(target)];
    };
    const drawer = page.locator('#transaction-drawer');
    const form = page.getByTestId('transfer-form');
    const submit = form.getByTestId('transfer-submit-btn');
    const amount = form.getByTestId('transfer-amount-input');
    const openTransfer = async () => {
      await addTransactionPage.gotoAddTransaction('expense');
      await drawer.locator('[data-tab="transfer"]').click();
      await form.getByTestId('transfer-from-select').selectOption({ label: source.name });
      await form.getByTestId('transfer-to-select').selectOption({ label: target.name });
    };

    await openTransfer();
    await amount.fill('60000');
    await loseNextResponse(page, '**/api/accounts/transfer');
    await submit.click();
    await expect(form.getByText('Network error. Please try again.')).toBeVisible();
    await submit.click();
    await expect(drawer).toBeHidden();
    expect(await balances()).toEqual([40000, 60000]);

    await openTransfer();
    await amount.fill('10000');
    await loseNextResponse(page, '**/api/accounts/transfer');
    await submit.click();
    await expect(form.getByText('Network error. Please try again.')).toBeVisible();
    await amount.fill('15000');
    await submit.click();
    await expect(form.getByText('already saved with different details')).toBeVisible();
    await form.getByRole('button', { name: 'Open saved entry' }).click();
    await expect(drawer).toContainText('Edit Transfer');
    await expect(amount).toHaveValue(/^10\D?000$/);
    await amount.fill('15000');
    await submit.click();
    await expect(drawer).toBeHidden();
    expect(await balances()).toEqual([25000, 75000]);
  });

  test('edit an expense, then delete it', async ({ page, request }) => {
    const title = `E2E Edit ${generateTestId()}`;
    const editedTitle = `${title} edited`;
    await createTransactionViaAPI(request, {
      type: 'expense',
      amount: TEST_AMOUNTS.SMALL_EXPENSE,
      categoryId: expenseCategory.id,
      accountId: account.id,
      description: title,
    });

    await page.goto(`/transactions?type=expense&search=${encodeURIComponent(title)}`);
    const card = transactionCard(page, title);
    await card.hover();
    await rowAction(card, 'edit').click();

    const form = page.locator('#transaction-drawer [data-testid="transaction-form"]:visible');
    await expect(form).toBeVisible();
    await expect(form.getByTestId('transaction-date-custom')).not.toHaveAttribute('aria-pressed');
    await form.locator('[data-testid="transaction-description-input"]').fill(editedTitle);
    await form
      .locator('[data-testid="transaction-amount-input"]')
      .fill(String(TEST_AMOUNTS.MEDIUM_EXPENSE));
    const [updateResponse] = await Promise.all([
      page.waitForResponse(
        (resp) => resp.url().includes('/api/transactions/') && resp.request().method() === 'PUT'
      ),
      form.locator('[data-testid="transaction-submit-btn"]').click(),
    ]);
    expect(updateResponse.ok()).toBe(true);

    await page.goto(`/transactions?type=expense&search=${encodeURIComponent(editedTitle)}`);
    const editedCard = transactionCard(page, editedTitle);
    await expect(editedCard).toContainText(
      new Intl.NumberFormat('id-ID').format(TEST_AMOUNTS.MEDIUM_EXPENSE)
    );

    await editedCard.hover();
    await rowAction(editedCard, 'delete').click();
    await expect(page.locator('#delete-dialog[open]')).toBeVisible();
    const [deleteResponse] = await Promise.all([
      page.waitForResponse(
        (resp) => resp.url().includes('/api/transactions/') && resp.request().method() === 'DELETE'
      ),
      page.getByTestId('confirm-delete-btn').click(),
    ]);
    expect(deleteResponse.ok()).toBe(true);

    await page.reload();
    await expect(transactionCard(page, editedTitle)).toHaveCount(0);
  });

  test('swipe an expense away, undo it, then delete it for good @mobile', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'swipe is the phone row layout');
    const title = `E2E Swipe ${generateTestId()}`;
    await createTransactionViaAPI(request, {
      type: 'expense',
      amount: TEST_AMOUNTS.SMALL_EXPENSE,
      categoryId: expenseCategory.id,
      accountId: account.id,
      description: title,
      date: today(),
    });
    await page.goto(`/transactions?type=expense&search=${encodeURIComponent(title)}`);
    const card = transactionCard(page, title);
    const row = card.locator('[data-row-open]:visible');
    await expect(row).toBeVisible();

    // Real touch input, so the page's pointer handlers see a finger, not a mouse
    const cdp = await page.context().newCDPSession(page);
    const fullSwipe = async () => {
      const box = await row.boundingBox();
      if (!box) throw new Error('row has no box');
      const y = box.y + box.height / 2;
      const touch = (type: string, x?: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x === undefined ? [] : [{ x, y }],
        });
      await touch('touchStart', box.x + box.width - 20);
      for (let step = 1; step <= 12; step++) {
        await touch('touchMove', box.x + box.width - 20 - (box.width - 60) * (step / 12));
      }
      await touch('touchEnd');
    };

    let deletes = 0;
    page.on('request', (req) => {
      if (req.method() === 'DELETE' && req.url().includes('/api/transactions/')) deletes += 1;
    });

    await fullSwipe();
    await expect(card).toBeHidden();
    // A tap, not a click: an emulated mouse would stay over the spot where the next toast
    // appears, and hovering a toast pauses it
    await page.getByRole('button', { name: 'Undo' }).tap();
    await expect(row).toBeVisible();
    expect(deletes).toBe(0);

    await fullSwipe();
    await expect(card).toBeHidden();
    const deleteResponse = await page.waitForResponse(
      (resp) => resp.url().includes('/api/transactions/') && resp.request().method() === 'DELETE',
      { timeout: 10000 }
    );
    expect(deleteResponse.ok()).toBe(true);
    expect(deletes).toBe(1);

    await page.reload();
    await expect(transactionCard(page, title)).toHaveCount(0);
  });

  test('add an income', async ({ page, addTransactionPage }) => {
    const title = `E2E Income ${generateTestId()}`;

    await addTransactionPage.gotoAddTransaction('income');
    await addTransactionPage.fillAndSubmit({
      type: 'income',
      amount: TEST_AMOUNTS.MEDIUM_INCOME,
      categoryName: incomeCategory.name,
      accountName: account.name,
      description: title,
      date: today(),
    });

    await page.goto(`/transactions?type=income&search=${encodeURIComponent(title)}`);
    await expect(transactionCard(page, title)).toContainText(
      new Intl.NumberFormat('id-ID').format(TEST_AMOUNTS.MEDIUM_INCOME)
    );
  });

  test('change a budget and see spending count against it', async ({ request, budgetPage }) => {
    const categoryName = `E2E Budget ${generateTestId()}`;
    const category = await createCategoryViaAPI(request, { name: categoryName, type: 'expense' });
    const budgetAmount = TEST_AMOUNTS.BUDGET_MEDIUM;
    const spent = TEST_AMOUNTS.MEDIUM_EXPENSE;

    // The ledger shows categories with an allocation.
    await setBudgetViaAPI(request, category.id, TEST_AMOUNTS.BUDGET_SMALL);

    await budgetPage.gotoBudget();
    await budgetPage.setBudget(category.id, budgetAmount);
    await budgetPage.expectBudgetSet(category.id, budgetAmount);

    await createTransactionViaAPI(request, {
      type: 'expense',
      amount: spent,
      categoryId: category.id,
      accountId: account.id,
      description: `${categoryName} spend`,
    });

    await budgetPage.gotoBudget();
    await budgetPage.expectCategorySpent(category.id, spent);
    await budgetPage.expectCategoryPercentage(category.id, 16.67);
    await budgetPage.expectBudgetSet(category.id, budgetAmount);
  });
});
