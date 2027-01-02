import { spawnSync } from 'node:child_process';
import { expect, test, type Page, type Request } from '@playwright/test';
import {
  CONTAINERS,
  PAGE_NAMES,
  PREVIOUS_RELEASE,
  type DatabaseName,
  type PageName,
} from './check-target';
import { exceptionsFor } from './exceptions';

interface Account {
  id: string;
  type: string;
}

async function pathsFor(name: PageName, page: Page): Promise<string[]> {
  if (name !== '/accounts/[id]') return [name];

  const response = await page.request.get('/api/accounts');
  expect(response.status()).toBe(200);
  const { data } = (await response.json()) as { data: Account[] };
  const onePerType = new Map(data.map((account) => [account.type, account.id]));
  expect(onePerType.size).toBeGreaterThan(0);
  return [...onePerType.values()].map((id) => `/accounts/${id}`);
}

function serverErrorsSince(container: string, startedAt: Date): string {
  const logs = spawnSync('docker', ['logs', '--since', startedAt.toISOString(), container], {
    encoding: 'utf8',
  });
  expect(logs.status, `docker logs ${container}`).toBe(0);
  return logs.stderr;
}

async function openCompletePage(page: Page, path: string): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), `${path} status`).toBe(200);
  expect(new URL(page.url()).pathname, `${path} final address`).toBe(path);
  const html = (await response?.text()) ?? '';
  expect(html.includes('</html>'), `${path} arrives complete`).toBe(true);
  await expect(page.locator('main').first()).toBeVisible();
}

for (const name of PAGE_NAMES) {
  test(`${name} opens on the previous release`, async ({ page, baseURL }, { project }) => {
    const approved = exceptionsFor(PREVIOUS_RELEASE).some(
      (entry) => entry.breaks === 'page' && entry.database === project.name && entry.page === name
    );
    test.fail(approved, 'Approved in exceptions.ts');

    const problems: string[] = [];
    const openRequests = new Set<Request>();
    page.on('request', (request) => openRequests.add(request));
    page.on('requestfinished', (request) => openRequests.delete(request));
    page.on('requestfailed', (request) => openRequests.delete(request));
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 500) problems.push(`${response.status()} from ${response.url()}`);
    });

    const signIn = await page.request.post('/api/auth/sign-in/email', {
      headers: { origin: baseURL! },
      data: { email: 'demo@example.com', password: 'demo123456789' },
    });
    expect(signIn.status(), 'demo sign-in').toBe(200);

    const startedAt = new Date();
    for (const path of await pathsFor(name, page)) {
      await openCompletePage(page, path);
      await expect.poll(() => openRequests.size, { message: `${path} open requests` }).toBe(0);
    }
    expect(problems).toEqual([]);
    expect(serverErrorsSince(CONTAINERS[project.name as DatabaseName], startedAt)).toBe('');
  });
}
