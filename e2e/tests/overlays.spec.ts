import { test, expect } from './test.fixture';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
} from '../helpers';

// Native overlays: popover menus and modal dialogs must close on Escape and outside clicks,
// and keep keyboard focus where a user expects it.
test.describe('Overlays', () => {
  test('transaction actions menu opens, takes arrow keys and closes @mobile', async ({
    page,
    request,
  }) => {
    const id = generateTestId();
    const category = await createCategoryViaAPI(request, {
      name: `E2E Overlay ${id}`,
      type: 'expense',
    });
    const account = await createAccountViaAPI(request, {
      name: `E2E Overlay Account ${id}`,
      type: 'cash',
      balance: 1000000,
    });
    const transaction = await createTransactionViaAPI(request, {
      type: 'expense',
      amount: 12345,
      categoryId: category.id,
      accountId: account.id,
      description: `E2E overlay ${id}`,
    });

    await page.goto('/transactions');
    const card = page.locator(`[data-transaction-id="${transaction.id}"]`).first();
    const trigger = card.locator('[data-transaction-actions] button[popovertarget]:visible');
    const menu = page.locator('[role="menu"]:popover-open');

    await trigger.click();
    await expect(menu).toBeVisible();

    await trigger.press('ArrowDown');
    await expect(menu.locator('[role="menuitem"]:focus')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    await trigger.click();
    await expect(menu).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(menu).toHaveCount(0);
  });

  test('modal dialog keeps focus inside and closes on Escape and backdrop click', async ({
    page,
  }) => {
    await page.goto('/accounts');
    const openButton = page.locator('[data-add-account-btn]:visible').first();
    const dialog = page.locator('dialog#account-form-modal');

    await openButton.click();
    await expect(dialog).toHaveJSProperty('open', true);
    expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true);

    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      const focusOutside = await page.evaluate(() => {
        const active = document.activeElement;
        return !!active && active !== document.body && !active.closest('dialog[open]');
      });
      expect(focusOutside).toBe(false);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);

    await openButton.click();
    await expect(dialog).toHaveJSProperty('open', true);
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveJSProperty('open', false);
  });
});
