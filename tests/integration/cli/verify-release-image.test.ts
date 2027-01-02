import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { fixture } from '../../helpers/release-image';

function runGate(input: unknown, args: string[]) {
  try {
    const stdout = execFileSync('bun', ['run', 'aw', 'verify-release-image', ...args], {
      input: JSON.stringify(input),
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { status: 0, stdout };
  } catch (error) {
    if (error instanceof Error && 'status' in error && 'stdout' in error) {
      return { status: error.status, stdout: String(error.stdout) };
    }
    throw error;
  }
}

test('the CLI requires an explicit phase before returning a rollout image', () => {
  const { runtime: _, ...evidence } = fixture();
  const passed = runGate(evidence, ['--phase', 'preflight']);
  const noPhase = runGate(evidence, []);
  const badPhase = runGate(evidence, ['--phase', 'unknown']);

  expect(passed.status).toBe(0);
  expect(passed.stdout.trim()).toBe(evidence.dokploy.dockerImage);
  for (const result of [noPhase, badPhase]) {
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain(evidence.dokploy.dockerImage);
  }
});

test('the CLI rejects write-back before returning a rollout image', () => {
  const evidence = fixture();
  const blocked = runGate(
    { ...evidence, dokploy: { ...evidence.dokploy, registryId: 'configured' } },
    ['--phase', 'preflight']
  );

  expect(blocked.status).toBe(1);
  expect(blocked.stdout).toBe('');
});
