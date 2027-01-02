import { test, expect } from './test.fixture';
import type { Page } from '@playwright/test';

const LOCK_CHECK = '**/api/app-lock';
const html = (page: Page) => page.locator('html');

const setBackground = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

const paintedElements = (page: Page) =>
  page
    .locator('body')
    .evaluate((body) =>
      [...body.querySelectorAll<HTMLElement>('*')]
        .filter(
          (element) =>
            getComputedStyle(element).visibility === 'visible' && element.getClientRects().length
        )
        .map((element) => element.innerText || element.tagName)
    );

async function traverse(page: Page, step: 'goBack' | 'goForward') {
  const swapped = page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        document.addEventListener('astro:after-swap', () => resolve(), { once: true })
      )
  );
  await page[step]();
  await swapped;
}

async function openTransactionForm(page: Page) {
  await page.goto('/transactions');
  await expect(html(page)).not.toHaveAttribute('data-app-lock-pending');
  await page.getByRole('button', { name: 'New Transaction', exact: true }).first().click();
  const title = page.locator('#drawer-form-expense-title');
  await title.fill('Synthetic draft');
  return title;
}

for (const attribute of ['data-app-lock-pending', 'data-app-lock-masked']) {
  test(`${attribute} shows only the logo, even over an open dialog`, async ({ page }) => {
    await openTransactionForm(page);
    await html(page).evaluate((root, name) => root.setAttribute(name, 'true'), attribute);

    expect(await paintedElements(page)).toEqual([]);
    expect(await html(page).ariaSnapshot()).not.toMatch(/Synthetic draft|button|heading|text/);
    const logo = await html(page).evaluate((root) => {
      const style = getComputedStyle(root, '::before');
      return { image: style.backgroundImage, top: style.top, width: style.width };
    });
    expect(logo.image).toContain('data:image/svg+xml');
    const { width, height } = page.viewportSize()!;
    expect(parseFloat(logo.top)).toBeCloseTo(height / 2, 0);
    expect(parseFloat(logo.width)).toBeCloseTo(Math.min(width * 0.2, height * 0.2, 88), 0);
  });
}

test('a failed check can be retried over an open form, which gets its focus back', async ({
  page,
}) => {
  const title = await openTransactionForm(page);
  await page.route(LOCK_CHECK, (route) => route.fulfill({ status: 503 }));
  await setBackground(page, true);
  await expect(title).toBeHidden();
  await setBackground(page, false);
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeFocused();
  await expect(title).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(retry).toBeFocused();

  await page.unroute(LOCK_CHECK);
  await retry.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Synthetic draft');
  await expect(retry).toBeHidden();
});

test('Back and Forward from a failed check run the check again on the page they open', async ({
  page,
}) => {
  await page.goto('/transactions');
  await expect(html(page)).not.toHaveAttribute('data-app-lock-pending');
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.getByRole('link', { name: 'Accounts', exact: true }).first().click();
  await expect(page).toHaveURL('/accounts');
  await expect(page).toHaveTitle(/^Accounts/);
  await page.route(LOCK_CHECK, (route) => route.fulfill({ status: 503 }));
  await setBackground(page, true);
  await setBackground(page, false);
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeFocused();

  await traverse(page, 'goBack');
  await expect(page).toHaveURL('/transactions');
  await expect(retry).toBeFocused();
  await expect(page.locator('#main-content')).toBeHidden();
  await expect(page).toHaveTitle('Allowealth');

  await page.unroute(LOCK_CHECK);
  await traverse(page, 'goForward');
  await expect(page).toHaveURL('/accounts');
  await expect(page.locator('#main-content')).toBeVisible();
  await expect(page).toHaveTitle(/^Accounts/);
  await expect(retry).toBeHidden();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
});
