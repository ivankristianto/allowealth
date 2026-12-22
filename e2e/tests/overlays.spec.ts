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
  test('transaction row panel docks beside the list, switches rows and returns focus', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'phones get the bottom sheet below');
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
    const [first, second] = await Promise.all(
      ['first', 'second'].map((label) =>
        createTransactionViaAPI(request, {
          type: 'expense',
          amount: 12345,
          categoryId: category.id,
          accountId: account.id,
          description: `E2E overlay ${label} ${id}`,
        })
      )
    );

    await page.goto(`/transactions?search=${encodeURIComponent(id)}`);
    const firstCard = page.locator(`[data-transaction-id="${first.id}"]`).first();
    const secondCard = page.locator(`[data-transaction-id="${second.id}"]`).first();
    const firstRow = firstCard.locator('[data-row-open]');
    const secondRow = secondCard.locator('[data-row-open]');
    const panel = page.locator('aside#transaction-row-panel');
    const title = panel.locator('[data-sheet-field="title"]');

    // One tab stop per row: the checkbox and hover actions are mouse shortcuts
    await expect(firstRow).toBeVisible();
    await firstRow.focus();
    await page.keyboard.press('Tab');
    expect(await firstCard.evaluate((card) => card.contains(document.activeElement))).toBe(false);
    await page.keyboard.press('Shift+Tab');
    await expect(firstRow).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(title).toHaveText(`E2E overlay first ${id}`);
    await expect(panel).toBeFocused();
    // Docked, not modal: the list behind stays live
    expect(await page.evaluate(() => document.querySelector('dialog:modal'))).toBeNull();

    await secondRow.click();
    await expect(title).toHaveText(`E2E overlay second ${id}`);
    await expect(secondRow).toHaveAttribute('aria-expanded', 'true');
    await expect(firstRow).toHaveAttribute('aria-expanded', 'false');

    await expect(panel).toBeFocused();
    const order = await page
      .locator('#transaction-list [data-row-open]')
      .evaluateAll((rows) =>
        rows.map((row) => row.closest('[data-transaction-id]')?.getAttribute('data-transaction-id'))
      );
    const towardFirst =
      order.indexOf(first.id) < order.indexOf(second.id) ? 'ArrowUp' : 'ArrowDown';
    await page.keyboard.press(towardFirst);
    await expect(title).toHaveText(`E2E overlay first ${id}`);

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(firstRow).toBeFocused();
    await expect(firstRow).toHaveAttribute('aria-expanded', 'false');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
  });

  test('a Dashboard row opens the docked panel in the right column and refreshes in place', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'phones get the bottom sheet below');
    const id = generateTestId();
    const category = await createCategoryViaAPI(request, {
      name: `E2E Dashboard ${id}`,
      type: 'expense',
    });
    const account = await createAccountViaAPI(request, {
      name: `E2E Dashboard Account ${id}`,
      type: 'cash',
      balance: 1000000,
    });
    const transaction = await createTransactionViaAPI(request, {
      type: 'expense',
      amount: 12345,
      categoryId: category.id,
      accountId: account.id,
      description: `E2E dashboard ${id}`,
    });

    await page.goto('/dashboard');
    const list = page.getByTestId('recent-transactions');
    const row = list.locator(`[data-transaction-id="${transaction.id}"] [data-row-open]`);
    const otherRow = list.locator('[data-row-open]').last();
    const panel = page.locator('aside#transaction-row-panel');
    const accounts = page.getByTestId('dashboard-accounts-widget');
    const spending = page.getByTestId('dashboard-spending-card');
    await expect(otherRow).toBeVisible();
    const spentBefore = await spending.textContent();
    await otherRow.scrollIntoViewIfNeeded();
    const listBox = await list.boundingBox();

    await otherRow.click();
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(accounts).toBeHidden();
    expect(await list.boundingBox()).toEqual(listBox);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(accounts).toBeVisible();
    await expect(otherRow).toBeFocused();

    await row.click();
    await expect(panel.locator('[data-sheet-field="title"]')).toHaveText(`E2E dashboard ${id}`);
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole('button', { name: /^Edit/ })).toBeVisible();
    await page.evaluate(() => (document.body.dataset.e2eMark = 'kept'));
    await panel.getByRole('button', { name: /^Delete/ }).click();
    await page.getByTestId('confirm-delete-btn').click();
    await expect(row).toHaveCount(0);
    await expect(panel).toBeHidden();
    await expect(accounts).toBeVisible();
    await expect(spending).not.toHaveText(spentBefore ?? '');
    expect(await page.evaluate(() => document.body.dataset.e2eMark)).toBe('kept');
  });

  test('the circle on a hovered row is its checkbox and starts select mode', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chrome', 'phones start select mode by long press');
    const id = generateTestId();
    const category = await createCategoryViaAPI(request, {
      name: `E2E Select ${id}`,
      type: 'expense',
    });
    const account = await createAccountViaAPI(request, {
      name: `E2E Select Account ${id}`,
      type: 'cash',
      balance: 1000000,
    });
    const transaction = await createTransactionViaAPI(request, {
      type: 'expense',
      amount: 12345,
      categoryId: category.id,
      accountId: account.id,
      description: `E2E select ${id}`,
    });

    await page.goto(`/transactions?search=${encodeURIComponent(id)}`);
    const card = page.locator(`[data-transaction-id="${transaction.id}"]`).first();
    const checkbox = card.locator('[data-bulk-select]');
    await expect(checkbox).toBeHidden();
    await card.hover();
    await checkbox.check();
    await expect(page.locator('[data-bulk-scope]')).toHaveAttribute('data-select-mode', 'true');
    await expect(page.locator('#bulk-select-all-bar')).toBeVisible();
    await page.locator('[data-select-mode-done]').click();
    await expect(checkbox).not.toBeChecked();
  });

  test('transaction action sheet is modal, keeps focus and returns it @mobile', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'the sheet is the phone row layout');
    const id = generateTestId();
    const category = await createCategoryViaAPI(request, {
      name: `E2E Sheet ${id}`,
      type: 'expense',
    });
    const account = await createAccountViaAPI(request, {
      name: `E2E Sheet Account ${id}`,
      type: 'cash',
      balance: 1000000,
    });
    const transaction = await createTransactionViaAPI(request, {
      type: 'expense',
      amount: 12345,
      categoryId: category.id,
      accountId: account.id,
      description: `E2E sheet ${id}`,
    });

    await page.goto('/transactions');
    const card = page.locator(`[data-transaction-id="${transaction.id}"]`).first();
    // The phone row is itself the button; one shared sheet serves every row
    const trigger = card.locator('[data-row-open]:visible');
    const sheet = page.locator('dialog#transaction-row-sheet');

    await trigger.click();
    await expect(sheet.locator('[data-sheet-field="title"]')).toHaveText(`E2E sheet ${id}`);
    await expect(sheet).toHaveJSProperty('open', true);
    expect(await sheet.evaluate((el) => el.matches(':modal'))).toBe(true);

    // Tab cycles through the sheet; the page behind it is inert (body is the browser's own stop)
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const focusOnPage = await page.evaluate(() => {
        const active = document.activeElement;
        return !!active && active !== document.body && !active.closest('dialog[open]');
      });
      expect(focusOnPage).toBe(false);
    }

    await page.keyboard.press('Escape');
    await expect(sheet).toHaveJSProperty('open', false);
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);

    await card.locator('[data-row-title]:visible').click();
    await expect(sheet).toHaveJSProperty('open', true);
    await page.mouse.click(5, 5);
    await expect(sheet).toHaveJSProperty('open', false);
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
  });

  test('modal dialog keeps focus inside and closes on Escape and backdrop click', async ({
    page,
  }) => {
    await page.goto('/accounts');
    const dialog = page.locator('dialog#account-form-modal');

    // Add account sits in the header menu, or on the empty list. A menu that just closed can
    // still be fading out, so wait for the popover itself to be open before choosing the item.
    const menu = page.locator('[popover]:has([data-add-account-btn])');
    const openForm = async () => {
      const emptyState = page.locator('[data-add-account-btn]:not([role="menuitem"]):visible');
      if (await emptyState.count()) return emptyState.first().click();
      await expect(async () => {
        if (!(await menu.evaluate((el) => el.matches(':popover-open')))) {
          await page.locator('[data-testid="account-page-actions"]').click();
        }
        expect(await menu.evaluate((el) => el.matches(':popover-open'))).toBe(true);
      }).toPass();
      await menu.locator('[data-add-account-btn]').click();
    };

    await openForm();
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

    await openForm();
    await expect(dialog).toHaveJSProperty('open', true);
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveJSProperty('open', false);
  });

  test('Back closes an open drawer without leaving or re-rendering the page @mobile', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await page.locator('a[href="/transactions"]:visible').first().click();
    await page.waitForURL(/\/transactions/);
    // A page swap would replace <body> and drop this mark
    await page.evaluate(() => (document.body.dataset.e2eMark = 'kept'));
    const drawer = page.locator('#transaction-drawer');
    const openDrawer = async () => {
      await page.locator('[data-open-transaction-drawer]:visible').first().click();
      await expect(drawer).toHaveClass(/drawer-open/);
    };
    const historyLength = () => page.evaluate(() => history.length);

    await openDrawer();
    const lengthWithDrawer = await historyLength();
    await page.goBack();
    await expect(drawer).not.toHaveClass(/drawer-open/);
    await expect(page).toHaveURL(/\/transactions/);
    expect(await page.evaluate(() => document.body.dataset.e2eMark)).toBe('kept');

    // Reopening reuses the entry, and closing with X steps off it, so one Back leaves the page
    await openDrawer();
    expect(await historyLength()).toBe(lengthWithDrawer);
    await drawer.locator('[data-close-drawer]').click();
    await expect(drawer).not.toHaveClass(/drawer-open/);
    await expect
      .poll(() => page.evaluate(() => 'overlayEntry' in (history.state ?? {})))
      .toBe(false);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/);
  });
});
