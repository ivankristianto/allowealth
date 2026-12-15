import { expect, test } from 'bun:test';
import { fixture } from '../helpers/release-image';

const command = ['bun', 'run', 'aw', 'verify-release-image'];

test('the CLI requires an explicit phase before returning a rollout image', () => {
  const { runtime: _, ...evidence } = fixture();
  const stdin = Buffer.from(JSON.stringify(evidence));
  const passed = Bun.spawnSync([...command, '--phase', 'preflight'], { stdin });
  const noPhase = Bun.spawnSync(command, { stdin });
  const badPhase = Bun.spawnSync([...command, '--phase', 'unknown'], { stdin });

  expect(passed.exitCode).toBe(0);
  expect(passed.stdout.toString().trim()).toBe(evidence.dokploy.dockerImage);
  for (const result of [noPhase, badPhase]) {
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout.toString()).not.toContain(evidence.dokploy.dockerImage);
  }
});

test('the CLI rejects write-back before returning a rollout image', () => {
  const evidence = fixture();
  const blocked = Bun.spawnSync([...command, '--phase', 'preflight'], {
    stdin: Buffer.from(
      JSON.stringify({ ...evidence, dokploy: { ...evidence.dokploy, registryId: 'configured' } })
    ),
  });

  expect(blocked.exitCode).not.toBe(0);
  expect(blocked.stdout.toString()).toBe('');
  expect(blocked.stderr.toString()).toContain('Dokploy registry upload');
});
