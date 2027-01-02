import type { Page } from '@playwright/test';
import { createCategoryViaAPI, expectReadable, generateTestId } from '../helpers';
import { AccountsPage } from '../pages';
import { expect, test } from './test.fixture';

const OFFLINE_PASSWORD = 'synthetic offline password';

const openFromPage = (path: string, trigger: string) => async (page: Page) => {
  await page.goto(path);
  await page.locator(`${trigger}:visible`).first().click();
};

async function openAccountForm(page: Page) {
  const accounts = new AccountsPage(page);
  await accounts.goto();
  await accounts.openAddAccountModal();
}

async function openAccountValue(page: Page) {
  const accounts = new AccountsPage(page);
  await accounts.goto();
  await page.getByTestId('account-row-open').first().click();
  await page.locator('[data-account-sheet] [data-account-action="update"]').click();
}

async function openNewBudget(page: Page) {
  await page.goto('/budget');
  await createCategoryViaAPI(page.request, {
    name: `Unbudgeted ${generateTestId()}`,
    type: 'expense',
  });
  await page.reload();
  await page.getByTestId('set-new-budget-btn').click();
}

async function openCardBill(page: Page) {
  await page.goto('/accounts');
  await page.evaluate(() => {
    const trigger = document.createElement('button');
    trigger.dataset.payCardBill = JSON.stringify({
      accountId: 'synthetic-card',
      accountName: 'Synthetic card',
      currency: 'IDR',
      statementDate: '2027-04-17',
      dueDate: '2027-05-02',
      remaining: '50000',
    });
    document.body.append(trigger);
    trigger.click();
    trigger.remove();
  });
}

async function openOfflineCopy(page: Page) {
  await page.goto('/settings/offline-copy');
  await page.getByLabel('Password', { exact: true }).fill(OFFLINE_PASSWORD);
  await page.getByLabel('Password again').fill(OFFLINE_PASSWORD);
  await page.getByRole('button', { name: /Save a copy|Update the copy/ }).click();
  await expect(page.locator('[data-copy-status]')).toContainText('Saved.', { timeout: 30_000 });
  await page.goto('/offline');
}

const FORMS = [
  {
    name: 'open the offline copy',
    open: openOfflineCopy,
    form: '[data-unlock-form]',
    field: '#copy-password',
    wrong: '',
    message: 'Enter the password for this copy.',
    right: 'anything',
  },
  {
    name: 'add an account',
    open: openAccountForm,
    form: '#account-form-modal-form',
    field: '[name="name"]',
    wrong: '',
    message: 'Enter an account name.',
    right: 'Savings',
  },
  {
    name: 'update an account value',
    open: openAccountValue,
    form: '#account-update-value-modal-form',
    field: '[name="balance"]',
    wrong: '',
    message: 'Enter the new balance. It can be 0.',
    right: '0',
  },
  {
    name: 'add an account category',
    open: openFromPage('/accounts/categories', '[data-action="create-account-category"]'),
    form: '[data-account-category-form]',
    field: '[name="name"]',
    wrong: '',
    message: 'Enter a category name.',
    right: 'Property',
  },
  {
    name: 'add a budget category',
    open: openFromPage('/budget/categories', '[data-action="create-category"]'),
    form: '#category-form',
    field: '[name="name"]',
    wrong: '',
    message: 'Enter a category name.',
    right: 'Groceries',
  },
  {
    name: 'invite a member',
    open: openFromPage('/settings/members', '[data-open-modal="invite-member-modal"]'),
    form: '[data-invite-form]',
    field: '[name="email"]',
    wrong: 'someone',
    message: 'Enter a full email address, such as name@example.com.',
    right: 'someone@example.com',
  },
  {
    name: 'set a new budget',
    open: openNewBudget,
    form: '#set-new-budget-modal-form',
    field: '[name="budget_amount"]',
    wrong: '',
    message: 'Enter a monthly limit. It can be 0.',
    right: '0',
  },
  {
    name: 'pay a card bill',
    open: openCardBill,
    form: '[data-card-bill-pay-form]',
    field: '[name="amount"]',
    wrong: '',
    message: 'Enter the amount to pay.',
    right: '50000',
  },
  {
    name: 'change the forecast assumptions',
    open: openFromPage('/forecast', '[data-testid="forecast-assumptions-toggle"]'),
    form: '[data-forecast-assumptions] form',
    field: '[name="forecastAnnualRate"]',
    wrong: '101',
    message: 'Enter a number from 0 to 100.',
    right: '5',
  },
];

test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

for (const { name, open, form, field, wrong, message, right } of FORMS) {
  test(`a refused press says why: ${name}`, async ({ page }) => {
    await open(page);
    const input = page.locator(`${form} ${field}`);
    await input.fill(wrong);
    await page
      .locator(`${form} button[type="submit"], [data-form-submit]`)
      .filter({ visible: true })
      .click();

    const error = page.locator(form).getByText(message, { exact: true });
    await expectReadable(error);
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute(
      'aria-describedby',
      new RegExp(`(^| )${await error.getAttribute('id')}( |$)`)
    );

    await input.fill(right);
    await expect(error).toBeHidden();
    await expect(input).toHaveAttribute('aria-invalid', 'false');
  });
}
