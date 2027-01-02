import type { BrowserContext, Page } from '@playwright/test';
import { expect } from '../tests/test.fixture';
import { E2E_BASE_URL } from './server-url';

export const PASSWORD = 'synthetic offline password';
const PAGE_CONTENT = {
  '/dashboard': '#dashboard-page',
  '/transactions': '#transactions-page',
  '/accounts': '#accounts-page',
  '/budget': '[data-budget-page]',
};
export type SavedPage = keyof typeof PAGE_CONTENT;
export const PAGES = Object.keys(PAGE_CONTENT) as SavedPage[];
const STORE = { database: 'allowealth-offline-copy', store: 'copy', key: 'current' };

export async function signIn(page: Page, email = 'demo@example.com') {
  const response = await page.request.post('/api/auth/sign-in/email', {
    headers: { origin: E2E_BASE_URL },
    data: { email, password: 'demo123456789' },
  });
  expect(response.ok()).toBe(true);
}

export const readCopy = (page: Page) =>
  page.evaluate(
    ({ database, store, key }) =>
      new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
        const request = indexedDB.open(database, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(store);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const read = request.result.transaction(store).objectStore(store).get(key);
          read.onsuccess = () => {
            request.result.close();
            resolve(read.result);
          };
        };
      }),
    STORE
  );

export const changeCopy = (page: Page, change: Record<string, unknown>) =>
  page.evaluate(
    ({ target, changes }) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open(target.database, 1);
        request.onsuccess = () => {
          const write = request.result.transaction(target.store, 'readwrite');
          const store = write.objectStore(target.store);
          const read = store.get(target.key);
          read.onsuccess = () => store.put({ ...read.result, ...changes }, target.key);
          write.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
    { target: STORE, changes: change }
  );

export const status = (page: Page) => page.locator('[data-copy-status]');
export const bar = (page: Page) => page.locator('[data-saved-copy-bar]');
export const answer = (page: Page) => page.locator('[data-offline-answer]:popover-open');

export async function startSave(page: Page) {
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password again').fill(PASSWORD);
  await page.getByRole('button', { name: /Save a copy|Update the copy/ }).click();
}

export async function saveCopy(page: Page) {
  await page.goto('/settings/offline-copy');
  await startSave(page);
  await expect(status(page)).toContainText('Saved.', { timeout: 30_000 });
}

export async function goOffline(context: BrowserContext, page: Page, path = '/dashboard') {
  await context.setOffline(true);
  await page.goto(path).catch(() => null);
}

export async function unlock(page: Page, password = PASSWORD) {
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Open the copy' }).click();
}

export async function openCopy(context: BrowserContext, page: Page, path = '/dashboard') {
  await signIn(page);
  await saveCopy(page);
  await goOffline(context, page, path);
  await unlock(page);
  await expect(bar(page)).toContainText('Offline copy,');
}

export const pageSwitched = (page: Page) =>
  expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');

export async function openPage(page: Page, path: SavedPage) {
  if (new URL(page.url()).pathname !== path) {
    await page.evaluate(
      (href) => document.querySelector<HTMLElement>(`a[href="${href}"]`)!.click(),
      path
    );
  }
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(page.locator(PAGE_CONTENT[path])).toBeVisible();
  await pageSwitched(page);
}

export const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

export const isDeleted = (page: Page) => expect.poll(() => readCopy(page)).toBeUndefined();
