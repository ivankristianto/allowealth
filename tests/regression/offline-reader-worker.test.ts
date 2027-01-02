import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'http://localhost';
const FILES = ['/offline/', '/_astro/reader.js', '/favicon.svg'];
const PAGE_FILE = '/_astro/dashboard.js';
const NO_BUILD = "const OFFLINE_BUILD = 'none';";
const OLD_CACHE = 'offline-reader-old';
const VIEWS_CACHE = 'offline-copy-views';
const CLIENT = {
  id: 'synthetic-view',
  type: 'window',
  frameType: 'top-level',
  url: `${ORIGIN}/dashboard`,
};

type StorageFault = 'fails' | 'hangs' | 'lists files late';
type Listener = (event: Record<string, unknown>) => void;

const pathOf = (key: string | Request) =>
  new URL(typeof key === 'string' ? key : key.url, ORIGIN).pathname;

function databaseHolding(build?: string) {
  const answered = (result: unknown) => {
    const request: { result: unknown; onsuccess?: () => void } = { result };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const store = { get: () => answered(build && { build }) };
  const database = { transaction: () => ({ objectStore: () => store }), close() {} };
  return { open: () => answered(database) };
}

function startWorker(
  files: string[],
  savedBuild?: string,
  views = new Map<string, string>(),
  oldFiles = new Map<string, string>(),
  fault?: StorageFault
) {
  const stored = new Map<string, Map<string, string>>([
    [OLD_CACHE, oldFiles],
    [VIEWS_CACHE, views],
  ]);
  const listeners = new Map<string, Listener>();
  const network = { up: true, answers: true, requested: [] as string[] };

  async function fetchFrom(input: string | Request) {
    network.requested.push(pathOf(input));
    if (!network.answers) return new Promise<never>(() => {});
    if (!network.up) throw new TypeError('Failed to fetch');
    if (pathOf(input) === '/offline-copy-files.json') {
      return Response.json({ version: 'new', shell: files, files: [...files, PAGE_FILE] });
    }
    return new Response(`live ${pathOf(input)}`);
  }
  const workingCaches = {
    async open(name: string) {
      const cache = stored.get(name) ?? new Map<string, string>();
      stored.set(name, cache);
      return {
        match: async (key: string) =>
          cache.has(pathOf(key)) ? new Response(cache.get(pathOf(key))) : undefined,
        keys: async () => [...cache.keys()].map((path) => new Request(ORIGIN + path)),
        put: async (key: string, response: Response) =>
          void cache.set(pathOf(key), await response.text()),
        delete: async (key: string) => cache.delete(pathOf(key)),
        addAll: async (requests: Request[]) => {
          const bodies = await Promise.all(
            requests.map(async (request) => (await fetchFrom(request)).text())
          );
          requests.forEach((request, index) => cache.set(pathOf(request), bodies[index]!));
        },
      };
    },
    has: async (name: string) => stored.has(name),
    async match(key: string) {
      const body = [...stored.values()].find((cache) => cache.has(pathOf(key)))?.get(pathOf(key));
      return body === undefined ? undefined : new Response(body);
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
  };
  const answer = () =>
    fault === 'hangs' ? new Promise<never>(() => {}) : Promise.reject(new Error('No storage'));
  const lateList = { ...workingCaches, keys: () => Bun.sleep(150).then(workingCaches.keys) };
  const caches =
    fault === 'lists files late'
      ? lateList
      : fault
        ? { open: answer, has: answer, match: answer, keys: answer, delete: answer }
        : workingCaches;
  const openDatabase = () => {
    if (fault === 'fails') throw new Error('No storage');
    return {};
  };
  const source = readFileSync('public/app-lock-worker.js', 'utf8');
  expect(source).toContain(NO_BUILD);
  runInNewContext(source.replace(NO_BUILD, "const OFFLINE_BUILD = 'new';"), {
    self: {
      location: new URL(ORIGIN),
      registration: { active: null },
      skipWaiting() {},
      clients: {
        claim: async () => {},
        matchAll: async () => [CLIENT],
        get: async (id: string) => (id === CLIENT.id ? CLIENT : undefined),
      },
      addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    },
    caches,
    indexedDB: fault ? { open: openDatabase } : databaseHolding(savedBuild),
    fetch: fetchFrom,
    Request: class extends Request {
      constructor(input: string | Request, init?: RequestInit) {
        super(typeof input === 'string' ? new URL(input, ORIGIN) : input, init);
      }
    },
    Response,
    Headers,
    URL,
    AbortController,
    AbortSignal,
    setTimeout,
  });

  let cleanup: Promise<unknown> | undefined;
  async function visit() {
    await request('/dashboard', { mode: 'navigate' });
    await cleanup;
  }
  async function extendable(type: string) {
    let work: Promise<unknown> | undefined;
    listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  }
  async function tell(type: string) {
    let work: Promise<unknown> | undefined;
    const answers: unknown[] = [];
    listeners.get('message')!({
      source: CLIENT,
      data: { type },
      ports: [{ postMessage: (answer: unknown) => answers.push(answer) }],
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    });
    await work;
    return answers;
  }
  async function request(
    path: string,
    {
      from = CLIENT.id,
      ...init
    }: { from?: string; method?: string; mode?: string; destination?: string } = {}
  ) {
    let answer: Promise<Response> | undefined;
    listeners.get('fetch')!({
      clientId: from,
      request: { url: ORIGIN + path, method: 'GET', mode: 'cors', destination: '', ...init },
      respondWith: (response: Promise<Response>) => (answer = response),
      waitUntil: (work: Promise<unknown>) => (cleanup = work),
    });
    return answer;
  }
  return { stored, network, visit, extendable, tell, request };
}

describe('offline reader worker', () => {
  let worker: ReturnType<typeof startWorker>;

  beforeEach(async () => {
    worker = startWorker(FILES, 'new');
    await worker.extendable('install');
    await worker.extendable('activate');
    await worker.visit();
    worker.network.requested.length = 0;
  });

  test('keeps only the unlock page when an update finds a saved copy', () => {
    expect([...worker.stored.keys()].sort()).toEqual([VIEWS_CACHE, 'offline-reader-new']);
    expect([...worker.stored.get('offline-reader-new')!.keys()].sort()).toEqual([...FILES].sort());
  });

  test('stores nothing it serves later, neither pages nor API answers', async () => {
    const page = await worker.request('/dashboard', { mode: 'navigate', destination: 'document' });

    expect(await page!.text()).toBe('live /dashboard');
    expect(await worker.request('/api/accounts')).toBeUndefined();
    expect([...worker.stored.get('offline-reader-new')!.keys()].sort()).toEqual([...FILES].sort());
  });

  test('answers a failed navigation with the reader and a strict policy', async () => {
    worker.network.up = false;
    const page = await worker.request('/dashboard', { mode: 'navigate', destination: 'document' });

    expect(await page!.text()).toBe('live /offline/');
    expect(page!.headers.get('Cache-Control')).toBe('no-store');
    const policy = page!.headers.get('Content-Security-Policy')!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toContain('unsafe');
  });

  test('serves the files it keeps and leaves the others alone', async () => {
    worker.network.up = false;

    const script = await worker.request('/_astro/reader.js', { destination: 'script' });
    const icon = await worker.request('/favicon.svg', { destination: 'image' });
    expect(await script!.text()).toBe('live /_astro/reader.js');
    expect(await icon!.text()).toBe('live /favicon.svg');
    expect(await worker.request('/_astro/other.js', { destination: 'script' })).toBeUndefined();
  });

  test('keeps the files of the pages once a copy is being saved', async () => {
    expect(await worker.tell('offline-reader-prepare')).toEqual(['new']);
    worker.network.up = false;

    const script = await worker.request(PAGE_FILE, { destination: 'script' });
    expect(await script!.text()).toBe(`live ${PAGE_FILE}`);
  });

  test('keeps no files for a person without a copy', async () => {
    const without = startWorker(FILES);
    await without.extendable('install');
    await without.extendable('activate');

    expect(without.network.requested).toEqual([]);
    expect(await without.request('/_astro/reader.js', { destination: 'script' })).toBeUndefined();
  });

  test('drops the files with the copy', async () => {
    const files = new Map([['/offline/', 'the unlock page']]);
    const restarted = startWorker(FILES, undefined, new Map(), files);
    await restarted.extendable('activate');
    await restarted.visit();

    expect([...restarted.stored.keys()]).toEqual([VIEWS_CACHE]);
  });

  test('falls back to the plain page when no reader is cached', async () => {
    const plain = startWorker([]);
    plain.network.up = false;
    const page = await plain.request('/dashboard', { mode: 'navigate', destination: 'document' });

    expect(page!.status).toBe(503);
    expect(await page!.text()).toContain('You’re offline');
  });

  test('keeps the reader a saved copy was made with', async () => {
    const oldFiles = new Map([['/offline/', 'the old reader']]);
    const updated = startWorker(FILES, 'old', new Map(), oldFiles);
    await updated.extendable('install');
    await updated.extendable('activate');
    updated.network.up = false;

    const answer = await updated.request('/dashboard', { mode: 'navigate' });

    expect(await answer!.text()).toBe('the old reader');
    expect([...updated.stored.keys()]).toContain(OLD_CACHE);
  });

  describe('while an offline copy is open', () => {
    const isRefused = async (answer: Response | undefined) => answer?.type === 'error';

    test('refuses every write and every read but its own files', async () => {
      expect(await worker.tell('offline-copy-open')).toEqual([true]);
      worker.network.requested.length = 0;

      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(await isRefused(await worker.request('/api/transactions', { method }))).toBe(true);
      }
      expect(await isRefused(await worker.request('/api/accounts'))).toBe(true);
      expect(await isRefused(await worker.request('/api/ready', { method: 'POST' }))).toBe(true);
      expect(worker.network.requested).toEqual([]);
      expect(await (await worker.request('/api/ready'))!.text()).toBe('live /api/ready');
    });

    test('still refuses after the worker restarts', async () => {
      await worker.tell('offline-copy-open');
      const restarted = startWorker(FILES, undefined, worker.stored.get(VIEWS_CACHE));

      expect(await isRefused(await restarted.request('/api/x', { method: 'POST' }))).toBe(true);
      expect(restarted.network.requested).toEqual([]);
    });

    test('still refuses after an update that started before the copy opened', async () => {
      const update = startWorker(FILES, 'new', worker.stored.get(VIEWS_CACHE));
      await update.extendable('install');
      await worker.tell('offline-copy-open');
      await update.extendable('activate');

      expect(await isRefused(await update.request('/api/x', { method: 'POST' }))).toBe(true);
    });

    test('refuses writes from a frame or window it cannot name', async () => {
      await worker.tell('offline-copy-open');

      const answer = await worker.request('/api/x', { method: 'POST', from: 'unknown-frame' });

      expect(await isRefused(answer)).toBe(true);
    });
  });

  describe('while storage is slow to list its files', () => {
    const oldFiles = () =>
      new Map([
        ['/offline/', 'the unlock page'],
        ['/_astro/reader.js', 'the kept script'],
      ]);
    const openCopy = () => new Map([[`/offline-copy-view/${CLIENT.id}`, '']]);
    const script = { destination: 'script' };

    test('an open copy gets its own files and still no write', async () => {
      const slow = startWorker(FILES, 'old', openCopy(), oldFiles(), 'lists files late');
      slow.network.up = false;
      const save = await slow.request('/api/transactions', { method: 'POST' });
      const file = await slow.request('/_astro/reader.js', script);

      expect(save!.type).toBe('error');
      expect(await file!.text()).toBe('the kept script');
    });

    test('a network that never answers does not hide a kept file', async () => {
      const slow = startWorker(FILES, 'old', openCopy(), oldFiles(), 'lists files late');
      slow.network.answers = false;
      const file = await Promise.race([slow.request('/_astro/reader.js', script), Bun.sleep(1000)]);

      expect(await (file as Response).text()).toBe('the kept script');
    });
  });

  describe.each(['fails', 'hangs'] as const)('while storage %s', (fault) => {
    test('a live page saves, reads and loads its scripts at once', async () => {
      const live = startWorker(FILES, undefined, new Map(), new Map(), fault);
      const started = performance.now();

      for (const [path, init] of [
        ['/api/transactions', { method: 'POST' }],
        ['/api/app-lock', { method: 'POST' }],
        ['/_astro/dashboard.js', { destination: 'script' }],
        ['/dashboard', { mode: 'navigate' }],
      ] as const) {
        const answer = await Promise.race([live.request(path, init), Bun.sleep(1000)]);
        expect(await (answer as Response).text()).toBe(`live ${path}`);
      }
      expect(await live.request('/api/accounts')).toBeUndefined();

      expect(performance.now() - started).toBeLessThan(400);
    });

    test('a copy it already knows still gets no write through', async () => {
      const open = startWorker(FILES, undefined, new Map(), new Map(), fault);
      void open.tell('offline-copy-open').catch(() => {});

      const answer = await open.request('/api/transactions', { method: 'POST' });

      expect(answer!.type).toBe('error');
      expect(open.network.requested).toEqual([]);
    });
  });
});
