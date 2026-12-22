import { test, expect } from './test.fixture';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
  setBudgetViaAPI,
} from '../helpers';

test('the narrow mobile dock keeps Accounts and More readable and keyboard accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/transactions');
  const dock = page.getByRole('navigation', { name: 'Mobile navigation' });
  const accounts = dock.getByRole('link', { name: 'Accounts' });
  const more = dock.getByRole('button', { name: 'More' });
  const sheet = page.getByRole('dialog', { name: 'More' });
  const openAndCloseMore = async () => {
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  };

  await more.focus();
  await openAndCloseMore();

  await page.evaluate(() => {
    const showModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () {
      if (this.matches('[data-more-sheet]')) {
        const root = document.documentElement;
        root.dataset.moreOpens = String(Number(root.dataset.moreOpens ?? 0) + 1);
      }
      return showModal.call(this);
    };
    document.addEventListener('astro:after-swap', () => {
      const button = document.querySelector<HTMLButtonElement>('[data-more-open]');
      const sheet = document.querySelector<HTMLDialogElement>('[data-more-sheet]');
      if (!button?.checkVisibility({ visibilityProperty: true }) || !sheet) return;
      button.click();
      document.documentElement.dataset.mobileNavAtSwap = sheet.open ? 'opened' : 'missed';
      sheet.close();
    });
  });

  const html = page.locator('html');
  const activity = dock.getByRole('link', { name: 'Activity' });
  for (const link of [accounts, activity, accounts]) {
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(html).toHaveAttribute('data-mobile-nav-at-swap', 'opened');
    await expect(html).toHaveAttribute('data-more-opens', '1');
    await accounts.focus();
    await page.keyboard.press('Tab');
    await openAndCloseMore();
    await expect(html).toHaveAttribute('data-more-opens', '2');
  }

  const label = accounts.getByText('Accounts', { exact: true });
  expect(
    await label.evaluate((element) => {
      const tab = element.closest('a')!.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(element);
      const bounds = text.getBoundingClientRect();
      return (
        text.getClientRects().length === 1 && bounds.left >= tab.left && bounds.right <= tab.right
      );
    })
  ).toBe(true);

  await page.evaluate(() => document.dispatchEvent(new Event('app-lock:shield')));
  await page.keyboard.press('Enter');
  await expect(sheet).toBeHidden();
  await expect(html).toHaveAttribute('data-more-opens', '2');
});

test('the signed-out App Lock action is rounded and opens sign-in', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/app-lock');
  const signIn = page.getByRole('link', { name: 'Go to sign-in' });
  await expect(signIn).toHaveCSS('border-top-left-radius', '16px');
  await signIn.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/login$/);
});

test('the desktop profile menu is named by its visible username and returns keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/budget');
  const trigger = page.locator('[data-profile-button]');
  await expect(trigger).toBeVisible();
  const name = (await trigger.getByTestId('profile-display-name').innerText()).trim();
  await expect(trigger).toHaveAccessibleName(`${name} profile menu`);
  await expect(page.getByRole('menu', { name: 'User profile menu' })).toHaveCount(0);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const manage = page.getByRole('menuitem', { name: 'Manage account' });
  await expect(manage).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const security = page.getByTestId('profile-menu-security');
  await expect(security).toHaveAccessibleName(await security.innerText());
  await expect(security).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Enter');
  await security.click();
  await expect(page.getByTestId('settings-heading')).toBeFocused();
  await page.goBack();
  await expect(trigger).toBeFocused();
});

test('transaction controls include their visible signed amounts in compact and desktop layouts', async ({
  page,
}) => {
  const name = `E2E Spoken row ${generateTestId()}`;
  const { id: categoryId } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  const { id: accountId } = await createAccountViaAPI(page.request, {
    name,
    type: 'cash',
    balance: 250000,
  });
  const { id } = await createTransactionViaAPI(page.request, {
    type: 'expense',
    accountId,
    categoryId,
    amount: 125000,
    description: name,
  });
  await setBudgetViaAPI(page.request, categoryId, 200000);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/transactions');
  const ledgerRow = page.locator(`[data-transaction-id="${id}"] [data-row-open]`);
  await expect(ledgerRow).toBeVisible();
  const amountText = (await ledgerRow.locator('[data-row-amount]').innerText()).trim();
  await expect(ledgerRow).toHaveAccessibleName(
    new RegExp(amountText.replaceAll('.', '\\.') + '[ ,]')
  );
  await ledgerRow.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-row-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ledgerRow).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/budget');
  const details = page.locator(
    `[data-budget-table-row][data-category-id="${categoryId}"] [data-view-details]`
  );
  await expect(details).toBeVisible();
  await details.focus();
  await page.keyboard.press('Enter');
  const drilldownRow = page.locator(
    `[data-category-drilldown-content] [data-transaction-id="${id}"] [data-row-open]`
  );
  await expect(drilldownRow).toHaveAccessibleName(
    new RegExp(amountText.replaceAll('.', '\\.') + '[ ,]')
  );
  await page.keyboard.press('Escape');
  await expect(details).toBeFocused();
});
