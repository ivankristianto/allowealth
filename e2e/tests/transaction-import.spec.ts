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

  await page.goto('/transactions/import');
  const drop = page.getByRole('button', { name: 'Drop CSV file here or browse' });
  await expect(drop).toHaveAccessibleDescription(/Expected columns: date, type, amount/);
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
  await page.getByTestId('proceed-to-mapping-button').click();
  await page.getByTestId('confirm-import-button').click();
  await expect(page.getByTestId('stat-imported')).toHaveText('1');
});
