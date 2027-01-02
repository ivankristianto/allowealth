import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allowealth-migration-events-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function prepareDatabase(endpoint: string) {
  const startedAt = performance.now();
  const child = Bun.spawn(['bun', '--no-env-file', 'src/db/prepare-database.ts'], {
    env: {
      ...process.env,
      DATABASE_URL: join(dir, 'app.db'),
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: endpoint,
    },
    stdout: 'ignore',
    stderr: 'ignore',
  });
  return { code: await child.exited, ms: performance.now() - startedAt };
}

test('a migration reports its result', async () => {
  const bodies: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      bodies.push(await request.text());
      return Response.json({});
    },
  });
  const { code } = await prepareDatabase(`http://127.0.0.1:${server.port}/v1/logs`);
  await server.stop(true);

  expect(code).toBe(0);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('"stringValue":"migration"');
  expect(bodies[0]).toContain('"stringValue":"success"');
});

test('a log service that never answers delays the start by about a second at most', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Promise<Response>(() => {}),
  });
  const { code, ms } = await prepareDatabase(`http://127.0.0.1:${server.port}/v1/logs`);
  await server.stop(true);

  expect(code).toBe(0);
  expect(ms).toBeLessThan(4_000);
});
