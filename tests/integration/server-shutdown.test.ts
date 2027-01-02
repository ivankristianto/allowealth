import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SERVE = join(process.cwd(), 'docker/serve.ts');
const APP = `
import http from 'node:http';
import { Database } from 'bun:sqlite';
await Bun.sleep(Number(process.env.IMPORT_MS ?? 0));
const database = new Database('app.db');
database.run('PRAGMA journal_mode = WAL');
database.run('CREATE TABLE saved (id INTEGER)');
if (process.env.EVENTS) {
  globalThis[Symbol.for('allowealth.stopEventStream')] = async (outcome) => {
    console.log('last events ' + outcome);
    if (process.env.EVENTS === 'hang') await new Promise(() => {});
  };
}
export const startServer = () => {
  const server = http.createServer((req, res) => {
    const wait = Number(new URL(req.url, 'http://x').searchParams.get('wait') ?? 0);
    res.write('started ');
    setTimeout(() => {
      database.run('INSERT INTO saved VALUES (1)');
      res.end('finished');
    }, wait);
  });
  server.listen(0, '127.0.0.1', () => console.log('port ' + server.address().port));
  return { server: { server }, done: new Promise(() => {}) };
};`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allowealth-serve-'));
  mkdirSync(join(dir, 'dist/server'), { recursive: true });
  writeFileSync(join(dir, 'dist/server/entry.mjs'), APP);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function start(env: Record<string, string> = {}) {
  const child = Bun.spawn(['bun', SERVE], {
    cwd: dir,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let output = '';
  while (!/port \d+\n/.test(output)) output += decoder.decode((await reader.read()).value);
  const finish = async () => {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      output += decoder.decode(part.value);
    }
    return { code: await child.exited, output };
  };
  return { child, url: `http://127.0.0.1:${/port (\d+)/.exec(output)![1]}`, finish };
}

describe('container server on SIGTERM', () => {
  it('finishes an open request, refuses new ones, closes the database and exits 0', async () => {
    const { child, url, finish } = await start();
    const open = await fetch(`${url}/?wait=1000`);

    child.kill('SIGTERM');
    await Bun.sleep(300);
    const refused = await fetch(url).then(
      () => 'answered',
      () => 'refused'
    );

    expect(refused).toBe('refused');
    expect(await open.text()).toBe('started finished');
    const { code, output } = await finish();
    expect(code).toBe(0);
    expect(output).toContain('all requests finished');
    expect(Bun.file(join(dir, 'app.db-wal')).size).toBe(0);
    const database = new Database(join(dir, 'app.db'));
    expect(database.query('SELECT COUNT(*) AS n FROM saved').get()).toEqual({ n: 1 });
    database.close();
  });

  it('exits 0 when it is stopped before the server has started', async () => {
    const child = Bun.spawn(['bun', SERVE], {
      cwd: dir,
      env: { ...process.env, IMPORT_MS: '5000' },
      stdout: 'pipe',
    });
    await Bun.sleep(500);

    child.kill('SIGTERM');

    expect(await child.exited).toBe(0);
    expect(await new Response(child.stdout).text()).toContain('before the server started');
  });

  it('does not wait for an idle keep-alive connection', async () => {
    const { child, url, finish } = await start();
    await (await fetch(url, { headers: { connection: 'keep-alive' } })).text();
    const startedAt = performance.now();

    child.kill('SIGTERM');
    const { code } = await finish();

    expect(code).toBe(0);
    expect(performance.now() - startedAt).toBeLessThan(2_000);
  });

  it('sends the last events after open requests finish', async () => {
    const { child, url, finish } = await start({ EVENTS: 'answer' });
    const open = await fetch(`${url}/?wait=500`);

    child.kill('SIGTERM');
    await open.text();
    const { code, output } = await finish();

    expect(code).toBe(0);
    expect(output).toContain('last events success');
  });

  it('gives up on a request and a log service that never end before Docker would kill it', async () => {
    const { child, url, finish } = await start({ EVENTS: 'hang' });
    const open = await fetch(`${url}/?wait=60000`);
    const startedAt = performance.now();

    child.kill('SIGTERM');
    const { code, output } = await finish();
    await open.text().catch(() => '');

    expect(code).toBe(0);
    expect(output).toContain('last events time_limit');
    expect(output).toContain('time limit reached');
    expect(performance.now() - startedAt).toBeLessThan(9_500);
  }, 12_000);
});
