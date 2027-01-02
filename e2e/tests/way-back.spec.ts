import type { Page } from '@playwright/test';
import {
  completeOnboardingViaAPI,
  createAccountViaAPI,
  registerUserViaAPI,
} from '../helpers/api-helpers';
import { generateTestId } from '../helpers/test-data';
import { expect, test } from './test.fixture';

const monthsAgo = (count: number) => {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
};
const monthQuery = ({ year, month }: { year: number; month: number }) =>
  `year=${year}&month=${month}`;
const pathWithQuery = (page: Page) => {
  const { pathname, search } = new URL(page.url());
  return pathname + search;
};
const pressBack = (page: Page, parent: string) =>
  page.getByRole('link', { name: `Back to ${parent}`, exact: true }).click();

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('an account opens in the month of the list and returns to the month it shows', async ({
      page,
    }) => {
      const users = await (await page.request.get('/api/accounts')).json();
      const owner = users.data[0].created_by_user_id;
      const filters = `user_id=${owner}&currency=IDR`;
      await page.goto(`/accounts?${monthQuery(monthsAgo(3))}&${filters}`);
      await page.locator('[data-account-open]').first().click();
      await page.getByRole('link', { name: 'Open account and transactions' }).click();

      await expect(page).toHaveURL(/\/accounts\/[^/?]+\?/);
      const shown = monthsAgo(3);
      expect(new URL(page.url()).searchParams.get('month')).toBe(String(shown.month));
      await page.getByRole('tab', { name: 'Balance history' }).click();
      const earlier = monthsAgo(4);
      const key = `${earlier.year}-${String(earlier.month).padStart(2, '0')}`;
      await page.locator(`[data-balance-month="${key}"]`).click();
      await page.locator('[data-balance-transactions]:visible').click();
      await expect
        .poll(() => new URL(page.url()).searchParams.get('month'))
        .toBe(String(earlier.month));

      await pressBack(page, 'Accounts');
      await expect(page).toHaveURL(/\/accounts\?/);
      expect(pathWithQuery(page)).toBe(`/accounts?${monthQuery(earlier)}&${filters}`);
    });

    test('the links of the list follow a month change without a page load', async ({ page }) => {
      await page.goto('/accounts');
      await page.getByRole('button', { name: 'Previous period', exact: true }).click();
      await expect(page.getByTestId('historical-banner')).toBeVisible();
      await page.getByTestId('account-page-actions').click();
      await page.getByTestId('view-closed-accounts-btn').click();
      await expect(page).toHaveURL(/\/accounts\/closed/);
      await pressBack(page, 'Accounts');
      await expect(page).toHaveURL(/\/accounts\?/);
      expect(pathWithQuery(page)).toBe(`/accounts?${monthQuery(monthsAgo(1))}`);
    });

    test('budget history and categories return to the budget month', async ({ page }) => {
      const budget = `/budget?${monthQuery(monthsAgo(2))}`;
      for (const detail of ['history', 'categories']) {
        await page.goto(budget);
        const inHeader = page.locator(`a[href^="/budget/${detail}"]:visible`);
        if ((await inHeader.count()) === 0) {
          await page.getByRole('button', { name: 'More budget actions' }).click();
        }
        await inHeader.click();
        await expect(page).toHaveURL((url) => url.pathname === `/budget/${detail}`);
        await pressBack(page, 'Budget');
        await expect(page).toHaveURL((url) => url.pathname === '/budget');
        expect(pathWithQuery(page)).toBe(budget);
      }
    });

    test('the FIRE report returns to the report selection, also after a range change', async ({
      page,
    }) => {
      await page.goto('/reports?range=monthly');
      await page.locator('[data-range="yearly"]:visible').click();
      await expect(page).toHaveURL(/range=yearly/);
      const reports = pathWithQuery(page);
      await page.getByTestId('reports-fire-link').click();
      await expect(page).toHaveURL(/\/reports\/fire/);
      await page.locator('[data-fire-range-preset="6"]').click();
      await expect(page).toHaveURL(/months=6/);
      await page.locator('[data-fire-range-custom]').click();
      await page.getByRole('button', { name: 'Show range' }).click();
      await expect(page).toHaveURL(/start=/);
      await pressBack(page, 'Reports');
      await expect(page).toHaveURL((url) => url.pathname === '/reports');
      expect(pathWithQuery(page)).toBe(reports);
    });
  });
}

test('an address in the kept values never becomes the way back', async ({ page }) => {
  const { id } = await createAccountViaAPI(page.request, {
    name: `Way back ${generateTestId()}`,
    type: 'cash',
    balance: 0,
  });
  const outside = encodeURIComponent('https://evil.example/?year=2026');
  for (const [path, parent] of [
    [`/accounts/${id}`, '/accounts'],
    ['/accounts/closed', '/accounts'],
    ['/budget/history', '/budget'],
  ]) {
    await page.goto(`${path}?back=${outside}`);
    await expect(page.locator('[data-header-back]')).toHaveAttribute('href', parent!);
  }
});

test('a member report returns to all members, then to the expense report', async ({ page }) => {
  await page.goto('/reports/members?range=yearly');
  const member = page.locator('a[href*="/reports/members?"][href*="user_id="]').first();
  await member.click();
  await expect(page).toHaveURL(/user_id=/);
  await pressBack(page, 'Member spending');
  await expect(page).toHaveURL((url) => !url.searchParams.has('user_id'));
  await pressBack(page, 'Expense report');
  await expect(page).toHaveURL(
    (url) => url.pathname === '/reports/expenses' && url.searchParams.get('range') === 'yearly'
  );
});

test('the empty lists open the add transaction window', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
  });
  await registerUserViaAPI(context.request, {
    email: `${generateTestId()}@example.com`,
    password: 'demo123456789',
    name: 'Empty Lists',
  });
  await completeOnboardingViaAPI(context.request);
  const page = await context.newPage();
  for (const [path, name] of [
    ['/dashboard', 'Add Transaction'],
    ['/budget/history?year=2001', 'Start Tracking'],
  ] as const) {
    await page.goto(path);
    const button = page.locator('main').getByRole('button', { name, exact: true });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(page.locator('#transaction-drawer')).toHaveClass(/drawer-open/);
    await expect(page).toHaveURL((url) => url.pathname + url.search === path);
  }
  await context.close();
});

test('the page title stays readable beside the actions at 320px and 200% text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const accounts = await (await page.request.get('/api/accounts')).json();
  for (const path of [`/accounts/${accounts.data[0].id}`, '/reports/expenses']) {
    await page.goto(path);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const header = page.locator('[data-app-header]');
    await expect
      .poll(async () => (await header.locator('h1').boundingBox())!.width)
      .toBeGreaterThan(120);
    for (const control of await header.locator('a:visible, button:visible').all()) {
      const box = (await control.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
  }
});

for (const width of [1024, 1100]) {
  test(`a detail page keeps its title and every header control on screen at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const accounts = await (await page.request.get('/api/accounts')).json();
    for (const path of ['/reports/members', `/accounts/${accounts.data[0].id}`]) {
      await page.goto(path);
      const header = page.locator('[data-app-header]');
      const title = (await header.locator('h1').boundingBox())!;
      expect(title.width).toBeGreaterThanOrEqual(100);
      const button = (await header.getByRole('button', { name: 'New Transaction' }).boundingBox())!;
      expect(button.x + button.width).toBeLessThanOrEqual(width);
    }
  });
}
