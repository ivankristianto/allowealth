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
  test('transaction row panel docks right, switches rows and returns focus', async ({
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
    const panel = page.locator('dialog#transaction-row-sheet');
    const title = panel.locator('[data-sheet-field="title"]');

    // One tab stop per row: the checkbox and hover actions are mouse shortcuts
    await firstRow.focus();
    await page.keyboard.press('Tab');
    expect(await firstCard.evaluate((card) => card.contains(document.activeElement))).toBe(false);
    await page.keyboard.press('Shift+Tab');
    await expect(firstRow).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(title).toHaveText(`E2E overlay first ${id}`);
    expect(await panel.evaluate((el) => el.matches(':modal'))).toBe(true);
    // Docked to the right edge once its slide-in ends
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return box ? Math.round(box.x + box.width) : null;
      })
      .toBe(page.viewportSize()?.width);

    // The panel's empty lower part belongs to the panel, not to a row behind it
    const panelBox = await panel.boundingBox();
    if (!panelBox) throw new Error('panel has no box');
    await page.mouse.click(panelBox.x + panelBox.width / 2, panelBox.y + panelBox.height - 20);
    await expect(panel).toHaveJSProperty('open', true);
    await expect(title).toHaveText(`E2E overlay first ${id}`);

    // A click on another row through the clear backdrop shows that row
    const rowBox = await secondRow.boundingBox();
    if (!rowBox) throw new Error('second row has no box');
    await page.mouse.click(rowBox.x + 40, rowBox.y + rowBox.height / 2);
    await expect(title).toHaveText(`E2E overlay second ${id}`);
    await expect(panel).toHaveJSProperty('open', true);
    await expect(secondRow).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Escape');
    await expect(panel).toHaveJSProperty('open', false);
    await expect(secondRow).toBeFocused();
    await expect(secondRow).not.toHaveAttribute('aria-expanded');

    // Reduced motion: the panel opens in place, with no slide
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('Enter');
    await expect(panel).toHaveJSProperty('open', true);
    expect(await panel.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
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

    // A tap on the row text opens it too, and a tap on the dimmed page closes it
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
