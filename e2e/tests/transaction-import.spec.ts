import { createAccountViaAPI, createCategoryViaAPI, generateTestId } from '../helpers';
import { expect, test } from './test.fixture';

test('imports a CSV transaction using the named keyboard file chooser', async ({
  page,
  request,
}) => {
  const id = generateTestId();
  const account = `Import account ${id}`;
  const category = `Import category ${id}`;
  const description = `Imported transaction ${id}`;
  await createAccountViaAPI(request, { name: account, type: 'cash', balance: 1234500 });
  await createCategoryViaAPI(request, { name: category, type: 'expense' });

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/settings/data');
  await page.getByRole('link', { name: /Import transactions/ }).press('Enter');
  const drop = page.getByRole('button', { name: 'Drop CSV file here or browse' });
  await expect(drop).toHaveAccessibleDescription(/Expected columns: date, type, amount/);
  for (const id of ['file-label', 'csv-columns-hint']) {
    const element = page.locator(`#${id}`);
    await expect(element).toBeVisible();
    const right = await element.evaluate((node) => node.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(320);
  }
  const chooser = page.waitForEvent('filechooser');
  await drop.press('Enter');
  await (
    await chooser
  ).setFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `date,type,amount,currency,category,account,description\n2025-01-01,expense,15000,IDR,${category},${account},${description}`
    ),
  });
  await expect(page.getByTestId('preview-body')).toContainText(description);
  await expect(page.getByRole('heading', { name: 'Preview (First 10 rows)' })).toBeFocused();
  await page.getByTestId('proceed-to-mapping-button').press('Enter');
  await expect(page.getByRole('heading', { name: 'Map CSV columns' })).toBeFocused();
  const submit = page.getByTestId('confirm-import-button');
  const { promise: releaseResponse, resolve } = Promise.withResolvers<void>();
  await page.route(
    '**/api/transactions/import',
    async (route) => {
      await releaseResponse;
      await route.fulfill({
        status: 503,
        json: { success: false, error: { message: 'Import is temporarily unavailable.' } },
      });
    },
    { times: 1 }
  );

  try {
    await submit.press('Enter');
    await expect(page.getByRole('heading', { name: /Importing Transactions/ })).toBeFocused();
  } finally {
    resolve();
  }

  await expect(page.getByRole('heading', { name: 'Map CSV columns' })).toBeFocused();
  await expect(page.locator('#mapping-validation')).toHaveText(
    'Import is temporarily unavailable.'
  );
  await submit.press('Enter');
  await expect(page.getByRole('heading', { name: 'Import details' })).toBeFocused();
  await expect(page.getByTestId('stat-imported')).toHaveText('1');
});
