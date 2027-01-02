import { execFileSync } from 'node:child_process';
import { expect, test } from 'bun:test';

test('new passwords use Argon2id even with the retired PBKDF2 override', () => {
  const hash = execFileSync(
    process.execPath,
    [
      '--no-env-file',
      '-e',
      "import { hashPassword } from './src/lib/auth/password'; process.stdout.write(await hashPassword('SyntheticPassword123!'));",
    ],
    {
      cwd: new URL('../../../', import.meta.url),
      env: { PASSWORD_HASHER: 'pbkdf2' },
      encoding: 'utf8',
    }
  );

  expect(hash).toStartWith('$argon2id$v=19$m=65536,t=2,p=1$');
});
