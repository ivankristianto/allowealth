import { basename } from 'node:path';

export const DEFAULT_TEST_DATABASE_URL = 'db/.test.db';

/**
 * Picks the database the test run may touch. DATABASE_URL is ignored on purpose:
 * Bun loads .env before tests, and a checkout's .env can point at real data.
 */
export function resolveTestDatabaseUrl(env: Record<string, string | undefined>): string {
  const url = env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;

  if (!basename(url).includes('.test')) {
    throw new Error(
      `Refusing to run tests against "${url}": the test database file name must contain ".test" ` +
        `(e.g. ${DEFAULT_TEST_DATABASE_URL}). Set TEST_DATABASE_URL to choose another test database.`
    );
  }

  return perWorkerDatabaseUrl(url, env.BUN_TEST_WORKER_ID);
}

/** Gives each `bun test --parallel` worker its own file: db/.test.db becomes db/.test-w3.db. */
export function perWorkerDatabaseUrl(url: string, workerId: string | undefined): string {
  if (!workerId) return url;
  if (!/^\d+$/.test(workerId)) {
    throw new Error(`Unexpected BUN_TEST_WORKER_ID "${workerId}"`);
  }

  return url.endsWith('.db') ? `${url.slice(0, -3)}-w${workerId}.db` : `${url}-w${workerId}`;
}
