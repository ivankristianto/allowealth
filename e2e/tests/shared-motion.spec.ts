import { expect, test } from './test.fixture';
import { createAccountViaAPI, createCategoryViaAPI, generateTestId } from '../helpers';

test('drawer settles after Escape during entry and a live reduced-motion change @mobile', async ({
  page,
}) => {
  await page.goto('/transactions');
  const trigger = page.locator('[data-open-transaction-drawer]:visible').first();
  const drawer = page.locator('#transaction-drawer');
  const panel = drawer.locator('[data-drawer-content]');

  const timing = await trigger.evaluate((button) => {
    button.focus();
    (button as HTMLElement).click();
    const panel = document.querySelector('#transaction-drawer [data-drawer-content]');
    return panel?.getAnimations()[0]?.effect?.getTiming();
  });
  expect(timing).toMatchObject({ duration: 250, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' });

  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect.poll(() => page.evaluate(() => !!history.state?.overlayEntry)).toBe(false);

  await page.keyboard.press('Enter');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('[data-close-drawer]')).toBeFocused();
  expect(await panel.evaluate((node) => node.getAnimations().length)).toBe(0);
  await expect(panel).toHaveCSS('transform', 'none');
  await page.goBack();
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
});

test('a right swipe closes the drawer without consuming the previous page @mobile', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chrome', 'requires Chromium touch emulation');
  await page.goto('/dashboard');
  await page.goto('/transactions');
  const trigger = page.locator('[data-open-transaction-drawer]:visible').first();
  const drawer = page.locator('#transaction-drawer');
  const panel = drawer.locator('[data-drawer-content]');
  await trigger.click();
  await expect(panel).toHaveCSS('transform', 'none');

  const header = await drawer.getByRole('heading', { name: 'Add Transaction' }).boundingBox();
  if (!header) throw new Error('Drawer heading has no touch target');
  const start = { x: Math.round(header.x + 5), y: Math.round(header.y + 5) };
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ ...start, x: start.x + 160 }],
  });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
  await expect.poll(() => page.evaluate(() => !!history.state?.overlayEntry)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard(?:\?|$)/);
});

test('Reports uses the shared curve and cleans up opacity across period changes', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (this.matches('[data-island-region=summary]')) {
        this.setAttribute('data-test-fade-easing', animation.effect?.getTiming().easing ?? '');
      }
      return animation;
    };
  });
  await page.goto('/reports?range=monthly');
  const summary = page.locator('[data-report-page="overview"] [data-island-region=summary]');
  const previous = page.getByRole('button', { name: 'Previous period', exact: true });
  const initialUrl = page.url();
  await previous.click();
  await expect(page).not.toHaveURL(initialUrl);
  await expect(summary).toHaveAttribute('data-test-fade-easing', 'cubic-bezier(0.4, 0, 0.2, 1)');
  await expect.poll(() => summary.evaluate((node) => node.style.opacity)).toBe('');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await summary.evaluate((node) => node.removeAttribute('data-test-fade-easing'));
  const updatedUrl = page.url();
  await previous.click();
  await expect(page).not.toHaveURL(updatedUrl);
  await expect(summary).not.toHaveAttribute('data-test-fade-easing', /.+/);
  await expect(previous).toBeFocused();
});

test('success toast clears its entry transform and returns focus on manual dismissal', async ({
  page,
  request,
  addTransactionPage,
}) => {
  const id = generateTestId();
  const category = await createCategoryViaAPI(request, {
    name: `Motion category ${id}`,
    type: 'expense',
  });
  const account = await createAccountViaAPI(request, {
    name: `Motion account ${id}`,
    type: 'cash',
    balance: 1000000,
  });
  await addTransactionPage.gotoAddTransaction('expense');
  await addTransactionPage.fillAndSubmit({
    type: 'expense',
    amount: 500,
    categoryName: category.name,
    accountName: account.name,
    description: `Motion receipt ${id}`,
  });

  const drawer = page.locator('#transaction-drawer');
  const toast = page.getByTestId('toast-success').last();
  await expect(toast).toBeVisible();
  await expect(toast).toHaveCSS('transform', 'none');
  await expect(toast).toHaveCSS('opacity', '1');
  await expect(toast).not.toHaveAttribute('role', 'alert');
  expect(await toast.evaluate((node) => node.style.transform)).toBe('');

  await toast.getByRole('button', { name: 'Dismiss notification' }).focus();
  await page.keyboard.press('Enter');
  await expect(toast).toBeHidden();
  await expect
    .poll(() => drawer.evaluate((node) => node.contains(document.activeElement)))
    .toBe(true);
});
