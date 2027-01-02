import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HELPERS_DIR, '../..');

/** Backdates an account's last balance update by 45 days. The API always stamps "now". */
export function makeAccountStale(accountId: string): void {
  const output = execFileSync(
    'bun',
    [
      'run',
      path.join(HELPERS_DIR, 'db-query.ts'),
      path.join(PROJECT_ROOT, 'db', '.e2e.db'),
      'age-account',
      accountId,
    ],
    { encoding: 'utf-8', cwd: PROJECT_ROOT }
  );
  if (JSON.parse(output.trim()).changed !== 1) {
    throw new Error(`Account ${accountId} was not found in the E2E database`);
  }
}
