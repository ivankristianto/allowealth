import type { Page } from '@playwright/test';
import {
  answer,
  bar,
  goOffline,
  openCopy,
  openPage,
  PAGES,
  pageSwitched,
  readCopy,
  saveCopy,
  setHidden,
  signIn,
  unlock,
} from '../helpers/offline-copy';
import { expect, test } from './test.fixture';

test.use({ storageState: { cookies: [], origins: [] } });

const EDITING_CONTROLS = [
  '[data-open-transaction-drawer]',
  '[data-edit-transaction]',
  '[data-delete-transaction]',
  '[data-sheet-action]',
  'button[data-account-action]',
  '[data-edit-account]',
  '[data-update-value-account]',
  '[data-close-account]',
  '[data-pay-card-bill]',
  '[data-budget-editable]',
  '[data-logout-button]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
].join(', ');

const selectedMonth = (page: Page) => page.locator('[data-period-input]').first().inputValue();

const pressEveryRefusedControl = (page: Page) =>
  page.evaluate((editing) => {
    const shown = () => document.querySelector('[data-offline-answer]:popover-open');
    const refused = [...document.querySelectorAll<HTMLElement>('[data-offline-off]')].filter(
      (control) => !control.matches(':disabled')
    );
    const silent = refused.filter((control) => {
      shown()?.replaceChildren();
      control.click();
      return !shown()?.textContent;
    });
    const working = [...document.querySelectorAll(editing)].filter(
      (control) => !control.matches('[data-offline-off], :disabled')
    );
    return {
      pressed: refused.length,
      silent: silent.map(({ outerHTML }) => outerHTML.slice(0, 160)),
      working: working.map(({ outerHTML }) => outerHTML.slice(0, 160)),
      openDialogs: document.querySelectorAll('dialog[open]').length,
    };
  }, EDITING_CONTROLS);

const tryEveryRequest = (page: Page) =>
  page.evaluate(async () => {
    const url = `${location.origin}/api/transactions/offline-write`;
    const arrived: string[] = [];
    const attempt = async (name: string, send: () => unknown) => {
      try {
        const result = await send();
        if (result instanceof Response || result === true) arrived.push(name);
      } catch {
        return;
      }
    };
    const post = { method: 'POST', body: '{}' };
    const request = (Request: typeof XMLHttpRequest) =>
      new Promise((resolve, reject) => {
        const xhr = new Request();
        xhr.open('POST', url);
        xhr.onload = () => resolve(true);
        xhr.onerror = reject;
        xhr.send('{}');
      });
    await attempt('fetch', () => fetch(url, post));
    await attempt('XMLHttpRequest', () => request(XMLHttpRequest));
    await attempt('sendBeacon', () => navigator.sendBeacon(url, '{}'));

    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/settings/offline-copy';
    document.body.append(form);
    form.submit();
    form.requestSubmit();

    const frame = document.createElement('iframe');
    document.body.append(frame);
    const inner = frame.contentWindow as Window & typeof globalThis;
    await attempt('fetch in a frame', () => inner.fetch(url, post));
    await attempt('XMLHttpRequest in a frame', () => request(inner.XMLHttpRequest));
    inner.navigator.sendBeacon(url, '{}');
    frame.remove();
    form.remove();
    return arrived;
  });

test('the four pages open offline and change month, currency and list', async ({
  context,
  page,
}) => {
  await openCopy(context, page);
  await expect(page.getByTestId('dashboard-spending-card')).toBeVisible();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toHaveCount(0);

  for (const path of PAGES.slice(1)) {
    await openPage(page, path);
    const newest = await selectedMonth(page);
    const previous = page.locator('[data-period-nav="prev"]:visible').first();
    await previous.click();
    await expect.poll(() => selectedMonth(page)).not.toBe(newest);
    await expect(previous).toBeFocused();
    await previous.click();
    await expect(previous).toBeDisabled();
    await expect(page.locator('[data-period-trigger]:visible').first()).toBeFocused();
  }

  await openPage(page, '/transactions');
  await expect(page.locator('[data-day-header]').getByText(/Today|Yesterday/)).toHaveCount(0);
  await page.locator('[data-filter-type="income"]').click();
  await expect(page).toHaveURL(/type=income/);
  await page.locator('[data-row-open]:visible').first().click();
  await expect(page.locator('[data-row-panel]')).toBeVisible();
  for (const currency of ['USD', 'IDR']) {
    const option = page.locator(`[data-currency-value="${currency}"][role="radio"]`);
    await option.click();
    await expect(option).toHaveAttribute('aria-checked', 'true');
    await pageSwitched(page);
  }

  await page.locator('[data-open-transaction-drawer]:visible').first().click({ force: true });
  await expect(answer(page)).toContainText('doesn’t work in the offline copy');

  await setHidden(page, true);
  await expect(page.getByRole('button', { name: 'Open the copy' })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('nothing can be written from an open copy, offline or back online', async ({
      context,
      page,
    }) => {
      test.setTimeout(90_000);
      const rows = async () => {
        const bodies = ['/api/accounts', '/api/transactions?limit=100'].map(async (path) =>
          (await page.request.get(path)).text()
        );
        return Promise.all(bodies);
      };
      await openCopy(context, page);
      const before = await rows();
      const writes: string[] = [];
      context.on('response', (response) => {
        const request = response.request();
        if (!['GET', 'HEAD'].includes(request.method())) {
          writes.push(`${request.method()} ${request.url()}`);
        }
      });

      for (const offline of [true, false]) {
        await context.setOffline(offline);
        for (const path of PAGES) {
          await openPage(page, path);
          const { pressed, silent, working, openDialogs } = await pressEveryRefusedControl(page);
          expect(pressed).toBeGreaterThan(10);
          expect({ silent, working, openDialogs }).toEqual({
            silent: [],
            working: [],
            openDialogs: 0,
          });
        }
        expect(await tryEveryRequest(page)).toEqual([]);
        await expect(bar(page)).toBeVisible();
      }

      expect(writes).toEqual([]);
      expect(await rows()).toEqual(before);
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a refused press is shown and spoken above an open sheet', async ({ context, page }) => {
    await openCopy(context, page, '/transactions');
    await page.locator('[data-row-open]:visible').first().click();
    const sheet = page.locator('#transaction-row-sheet');
    await sheet.evaluate(async (element) => {
      const moving = element.getAnimations({ subtree: true });
      await Promise.all(moving.map((animation) => animation.finished));
    });
    for (const action of ['[data-sheet-edit]', '[data-sheet-convert]']) {
      const control = sheet.locator(action);
      await expect(control).toHaveAttribute('aria-disabled', 'true');
      await control.scrollIntoViewIfNeeded();
      const box = (await control.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(answer(page)).toBeInViewport();
      await expect(sheet.getByRole('status').filter({ hasText: 'offline copy' })).toHaveCount(1);
    }
  });
});

test('the keyboard cannot start an edit either', async ({ context, page }) => {
  await openCopy(context, page, '/budget');
  const edit = page.locator('[data-budget-editable]:visible').first();
  for (const key of ['Enter', 'Space', 'Control+Enter', 'Alt+Enter', 'Control+Space']) {
    await edit.focus();
    await page.keyboard.press(key);
    await expect(answer(page)).toContainText('doesn’t work in the offline copy');
    await expect(page.locator('main input:not([data-offline-off]):visible')).toHaveCount(0);
  }
  const sort = page.locator('main select:visible').first();
  const chosen = await sort.inputValue();
  await sort.focus();
  await page.keyboard.press('ArrowDown');
  expect(await sort.inputValue()).toBe(chosen);

  await openPage(page, '/transactions');
  const search = page.locator('#search-input');
  await expect(search).toHaveJSProperty('readOnly', true);
  await search.focus();
  await page.keyboard.type('a');
  await expect(search).toHaveValue('');
});

test('Back leaves an open copy on the first press', async ({ context, page }) => {
  await signIn(page);
  await saveCopy(page);
  await page.goto('/reports');
  await goOffline(context, page, '/budget');
  await unlock(page);
  await expect(bar(page)).toBeVisible();
  await pageSwitched(page);

  await page.goBack();

  await expect(page).toHaveURL(/\/reports/);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator('[data-budget-page]')).toHaveCount(0);
});

test('an opened window cannot be used to write', async ({ context, page }) => {
  await openCopy(context, page);
  await context.setOffline(false);
  const writes: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('offline-window')) writes.push(request.url());
  });
  await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const openers = [
      () => window.open('/dashboard', '_blank'),
      () => document.open('/dashboard', '_blank', 'width=300'),
      () => frame.contentWindow!.open('/dashboard', '_blank'),
    ];
    for (const open of openers) {
      const opened = open() as (Window & typeof globalThis) | null;
      for (let wait = 0; opened && wait < 10; wait++) {
        try {
          void opened.fetch('/api/offline-window', { method: 'POST' }).catch(() => {});
        } catch {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  });
  expect(writes).toEqual([]);
});

test('the browser keeps nothing readable', async ({ context, page }) => {
  await openCopy(context, page, '/transactions');
  const name = await page.locator('[data-row-open]:visible').first().innerText();
  const words = [name.split('\n')[0]!.trim(), 'demo@example.com', 'Demo Family'];
  expect(Object.keys((await readCopy(page))!).sort()).toEqual(
    ['build', 'data', 'expiresAt', 'format', 'iv', 'owner', 'salt', 'savedAt'].sort()
  );
  const kept = await page.evaluate(async () => {
    const files = await Promise.all(
      (await caches.keys()).map(async (cacheName) => {
        const cache = await caches.open(cacheName);
        return (await cache.keys()).map(({ url }) => new URL(url).pathname);
      })
    );
    const unlockPage = await (await caches.match('/offline/'))!.text();
    const values = [localStorage, sessionStorage].map((storage) => JSON.stringify(storage));
    return { files: files.flat(), text: [unlockPage, ...values].join('\n') };
  });
  for (const word of words) expect(kept.text).not.toContain(word);
  const known = ['/offline/', '/favicon.svg', '/scripts/theme-init.js'];
  expect(
    kept.files.filter(
      (path) => !/^\/(_astro|offline-copy-view)\//.test(path) && !known.includes(path)
    )
  ).toEqual([]);
});
