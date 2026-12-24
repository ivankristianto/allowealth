import { expect, test, type Page, type Request } from '@playwright/test';
import { completeOnboardingViaAPI, registerUserViaAPI } from '../helpers/api-helpers';
import { generateTestId } from '../helpers/test-data';

const BALANCE = '7654321';
const BALANCE_IN_ANY_FORM = /7\D{0,3}654\D{0,3}321/;

const figure = (page: Page) => page.getByTestId('calculator-figure');
const amount = (page: Page) => page.getByLabel('Starting amount');
const rate = (page: Page) => page.getByLabel('Yearly rate in percent');
const reader = (page: Page) => page.getByRole('slider', { name: 'Balance by year, read by year' });
const view = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Calculators' }).getByRole('link', { name });

async function openCalculators(page: Page): Promise<void> {
  await page.goto('/calculators');
  await expect(reader(page)).toHaveAttribute('aria-valuetext', /After 10 years/);
}

async function typeScenario(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(amount(page)).toBeFocused();
  await amount(page).pressSequentially('1000000');
  await rate(page).fill('10');
  await page.getByLabel('Years', { exact: true }).fill('2');
  await page.getByLabel('Interest is added').selectOption('yearly');
}

test('answers while typing and keeps the numbers through tabs and a reload @mobile', async ({
  page,
}) => {
  await openCalculators(page);
  await expect(page.getByTestId('calculator-example')).toBeVisible();

  await rate(page).fill('');
  await expect(page.getByText('Enter a yearly rate.').first()).toBeVisible();
  await expect(figure(page)).toBeHidden();
  await expect(page.locator('[data-calc-readout]')).toBeHidden();
  await expect(page.locator('[data-calc-chart-table] tbody tr')).toHaveCount(0);

  await typeScenario(page);
  await expect(amount(page)).toHaveValue('1.000.000');
  await expect(figure(page)).toHaveText(/1\.210\.000/);
  await expect(figure(page)).toBeInViewport();
  await expect(page.getByTestId('calculator-example')).toBeHidden();

  await rate(page).fill('101');
  await expect(page.getByRole('alert').filter({ hasText: 'from 0 to 100' })).toBeVisible();
  await expect(rate(page)).toHaveAttribute('aria-invalid', 'true');
  await rate(page).fill('20');
  await expect(figure(page)).toHaveText(/1\.440\.000/);

  await view(page, 'Loan & Mortgage').press('Enter');
  await expect(page).toHaveURL(/\/calculators\?tab=loan$/);
  await expect(view(page, 'Loan & Mortgage')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.getByLabel('Loan amount')).toBeVisible();
  await view(page, 'Compound Interest').click();
  await expect(page).toHaveURL(/\/calculators$/);
  await expect(figure(page)).toHaveText(/1\.440\.000/);
  await rate(page).fill('30');
  await page.reload();
  await expect(figure(page)).toHaveText(/1\.690\.000/);
});

test('keeps a scenario to compare and reads the chart from the keyboard', async ({ page }) => {
  await openCalculators(page);
  await typeScenario(page);
  await expect(figure(page)).toHaveText(/1\.210\.000/);
  await page.getByRole('button', { name: 'Keep to compare' }).click();
  await rate(page).fill('20');

  const comparison = page.getByRole('region', { name: 'Compared with the kept scenario' });
  await expect(comparison).toContainText('10% a year for 2 years');
  await expect(comparison).toContainText('+Rp230.000');

  await reader(page).focus();
  await reader(page).press('Home');
  await expect(reader(page)).toHaveAttribute(
    'aria-valuetext',
    /After 1 year, Put in Rp1\.000\.000.*Balance Rp1\.200\.000.*Kept Rp1\.100\.000/
  );
  await page.getByLabel('Years', { exact: true }).fill('0');
  await page.getByLabel('Months', { exact: true }).fill('1');
  await expect(reader(page)).toHaveAttribute('max', '2');
  await reader(page).press('Home');
  await expect(reader(page)).toHaveAttribute('aria-valuetext', /^After 1 month,(?!.*Kept)/);
  await page.reload();
  await expect(comparison).toContainText('10% a year for 2 years');

  await page.getByRole('button', { name: 'Stop comparing' }).click();
  await expect(comparison).toBeHidden();
  await page.getByRole('button', { name: 'Yearly table' }).press('Enter');
  await expect(page.getByRole('table', { name: 'Yearly table' }).getByRole('row')).toHaveCount(3);
});

test('an account balance stays out of the address, history and requests', async ({ page }) => {
  const sent: string[] = [];
  const addresses: string[] = [];
  const record = (request: Request) =>
    sent.push(`${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ''}`);
  page.on('request', record);
  await page.exposeFunction('recordAddress', (address: string) => addresses.push(address));
  await page.addInitScript(() => {
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = history[method].bind(history);
      history[method] = (state, title, url) => {
        const { recordAddress } = window as unknown as { recordAddress: (text: string) => void };
        recordAddress(`${JSON.stringify(state)} ${url ?? ''}`);
        original(state, title, url);
      };
    }
  });
  await page.route('**/api/accounts?currency=*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          { name: 'Test savings', balance: BALANCE, account_class: 'liquid' },
          { name: 'Test card', balance: '999', account_class: 'debt' },
        ],
      },
    })
  );
  await page.clock.install();
  const expectNoBalance = async () => {
    await expect(page).toHaveURL(/\/calculators$/);
    expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(
      BALANCE_IN_ANY_FORM
    );
    expect(addresses.join('\n')).not.toMatch(BALANCE_IN_ANY_FORM);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.join('\n')).not.toMatch(BALANCE_IN_ANY_FORM);
  };
  await openCalculators(page);
  await page.getByRole('button', { name: 'Use an account balance' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.getByRole('menuitem', { name: 'Test savings' }).click();
  await expect(amount(page)).toHaveValue('7.654.321');

  await amount(page).focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await expect(amount(page)).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+Z');
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(amount(page)).toHaveValue('7.654.321');
  await page.clock.runFor(1000);
  await expectNoBalance();
  await page.reload();
  await expect(amount(page)).toHaveValue('7.654.321');
  await expectNoBalance();

  await view(page, 'Savings Goal').click();
  await expect(page).toHaveURL(/tab=savings$/);
  await page.goBack();
  await expect(amount(page)).toHaveValue('7.654.321');

  await expectNoBalance();
});

test('signing out in one tab leaves nothing for a later sign-in in another', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, storageState: undefined });
  const signIn = () =>
    context.request.post('/api/auth/sign-in/email', {
      headers: { Origin: baseURL! },
      data: { email: process.env.E2E_USER_EMAIL ?? 'demo@example.com', password: 'demo123456789' },
    });
  expect((await signIn()).ok()).toBe(true);
  const left = await context.newPage();
  await openCalculators(left);
  await amount(left).fill(BALANCE);
  await expect(left.getByTestId('calculator-example')).toBeHidden();

  const signedOut = await context.request.post('/api/auth/sign-out', {
    headers: { Origin: baseURL! },
    data: {},
  });
  expect(signedOut.ok()).toBe(true);
  const stored = () => left.evaluate(() => JSON.stringify({ ...sessionStorage }));
  expect(await stored()).toContain(BALANCE);
  await left.reload();
  await expect(left).toHaveURL(/\/login/);
  await expect.poll(stored).not.toContain(BALANCE);

  expect((await signIn()).ok()).toBe(true);
  await openCalculators(left);
  await expect(left.getByTestId('calculator-example')).toBeVisible();
  await amount(left).fill(BALANCE);
  await expect.poll(stored).toContain(BALANCE);
  await context.clearCookies();
  expect((await signIn()).ok()).toBe(true);
  await left.goto('/accounts');
  await expect.poll(stored).not.toContain(BALANCE);
  await context.close();
});

test('the rate slider stands on, and steps from, a rate between quarter points', async ({
  page,
}) => {
  await openCalculators(page);
  const slider = page.getByRole('slider', { name: 'Yearly rate, slider' });
  const expectRate = async (value: string, shown: string) => {
    await expect(slider).toHaveValue(value);
    await expect(slider).toHaveAttribute('aria-valuetext', `${shown}%`);
    await expect(rate(page)).toHaveValue(shown);
  };
  for (const [typed, shown, key, value, landed] of [
    ['99.99', '99,99', 'ArrowLeft', '99.75', '99,75'],
    ['99.99', '99,99', 'ArrowRight', '100', '100'],
    ['99.99', '99,99', 'End', '100', '100'],
    ['6.13', '6,13', 'ArrowLeft', '6', '6'],
    ['6.13', '6,13', 'ArrowRight', '6.25', '6,25'],
    ['0.01', '0,01', 'ArrowLeft', '0', '0'],
  ] as const) {
    await rate(page).fill(typed);
    await expectRate(typed, shown);
    await slider.press(key);
    await expectRate(value, landed);
  }

  await rate(page).fill('5');
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.61, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  const dragged = Number(await slider.inputValue());
  expect(dragged).toBeGreaterThan(11);
  expect(dragged).toBeLessThan(13.5);
  expect(dragged * 4).toBe(Math.round(dragged * 4));
});

for (const [tab, label] of [
  ['compound', 'Yearly rate in percent'],
  ['loan', 'Yearly rate in percent'],
  ['savings', 'Yearly return in percent'],
] as const) {
  test(`${tab} accepts both rate limits and keeps answering when storage is full`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/calculators?tab=' + tab);
    await expect(figure(page)).toBeVisible();
    const field = page.getByLabel(label);
    await field.fill('0');
    await expect(field).toHaveAttribute('aria-invalid', 'false');
    const before = await figure(page).innerText();
    await page.evaluate(() => {
      for (let size = 4_000_000; size >= 1; size = Math.floor(size / 2)) {
        try {
          for (;;) sessionStorage.setItem(`fill-${sessionStorage.length}`, 'x'.repeat(size));
        } catch {
          continue;
        }
      }
    });
    const refused = page.waitForEvent(
      'console',
      (message) =>
        message.type() === 'warning' && message.text().includes('Calculator inputs are not kept')
    );
    await field.fill('100.0001');
    await refused;
    await expect(
      page.getByRole('alert').filter({ hasText: 'Type a rate from 0 to 100' })
    ).toBeVisible();
    await field.fill('100');
    await expect(figure(page)).toBeVisible();
    await expect(figure(page)).not.toHaveText(before);
    await expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(errors).toEqual([]);
  });
}

test('app lock keeps the inputs, signing out on the lock page removes them', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, storageState: undefined });
  await context.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === '(display-mode: standalone)'
        ? Object.defineProperty(match(query), 'matches', { value: true })
        : match(query);
  });
  await registerUserViaAPI(context.request, {
    email: `${generateTestId()}@example.com`,
    password: 'demo123456789',
    name: 'Lock Test',
  });
  await completeOnboardingViaAPI(context.request);
  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const inputs = [
    ['compound', 'Starting amount', BALANCE],
    ['loan', 'Loan amount', '4321987'],
    ['savings', 'Target', '8912345'],
  ] as const;
  for (const [tab, label, value] of inputs) {
    await page.goto('/calculators?tab=' + tab);
    await expect(figure(page)).toBeVisible();
    await page.getByRole('textbox', { name: label }).fill(value);
  }
  const stored = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  for (const [, , value] of inputs) await expect.poll(stored).toContain(value);

  await page.goto('/settings/security');
  const registered = page.waitForResponse('**/passkey/verify-registration');
  await page.locator('#add-passkey-btn').click();
  expect((await registered).ok()).toBe(true);
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  const lockScreen = page.getByRole('heading', { name: 'Allowealth is locked' });
  await expect(page).toHaveURL(/\/app-lock/);
  await expect(lockScreen).toBeVisible();
  for (const [, , value] of inputs) expect(await stored()).toContain(value);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lock now' })).toBeVisible();
  for (const [, , value] of inputs) expect(await stored()).toContain(value);

  await page.getByRole('button', { name: 'Lock now' }).click();
  await expect(page).toHaveURL(/\/app-lock/);
  await expect(lockScreen).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  for (const [, , value] of inputs) expect(await stored()).not.toContain(value);
  await context.close();
});
