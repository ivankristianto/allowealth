import { expect, test } from './test.fixture';

test('a wide table shows a cue only at the edges with more content', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/calculators?tab=loan');
  const toggle = page.getByRole('button', { name: 'Yearly table' });
  const table = page.getByRole('region', { name: 'Yearly table' });
  const panel = page
    .locator('[data-table-panel]')
    .filter({ has: page.locator('#loan-yearly-table') });
  const left = panel.locator('.scroll-hint-fade-left');
  const right = panel.locator('.scroll-hint-fade-right');
  const scrollTo = (fraction: number) =>
    table.evaluate((element, part) => {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) * part;
    }, fraction);
  const expectCues = async (leftOpacity: string, rightOpacity: string) => {
    await expect(left).toHaveCSS('opacity', leftOpacity);
    await expect(right).toHaveCSS('opacity', rightOpacity);
  };

  await expect(right).toBeHidden();
  await toggle.click();
  await expectCues('0', '1');
  await scrollTo(0.5);
  await expectCues('1', '1');
  await scrollTo(1);
  await expectCues('1', '0');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect
    .poll(() => table.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBe(0);
  await expectCues('0', '0');

  await toggle.click();
  await expect(left).toBeHidden();
});
