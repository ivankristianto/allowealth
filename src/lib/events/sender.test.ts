import { afterEach, describe, expect, test } from 'bun:test';
import type { EventRecord } from './otlp';
import { DEFAULT_LIMITS, EventSender, type SenderLimits } from './sender';

const KEY = 'Basic key-that-must-stay-secret';
const FAST: SenderLimits = {
  ...DEFAULT_LIMITS,
  intervalMs: 5,
  firstRetryMs: 5,
  pauseAfterFailureMs: 5,
  requestTimeoutMs: 100,
};

interface Received {
  at: number;
  names: string[];
  dropped: number;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function receiver(answer: (request: number) => Response | Promise<Response>) {
  const received: Received[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const body = (await request.json()) as {
        resourceLogs: [{ scopeLogs: [{ logRecords: Array<Record<string, never>> }] }];
      };
      const records = body.resourceLogs[0].scopeLogs[0].logRecords as unknown as Array<{
        eventName: string;
        attributes: Array<{ key: string; value: { intValue?: string } }>;
      }>;
      const dropped = records
        .flatMap((record) => record.attributes)
        .find((attribute) => attribute.key === 'allowealth.dropped_count');
      received.push({
        at: performance.now(),
        names: records.map((record) => record.eventName),
        dropped: Number(dropped?.value.intValue ?? 0),
      });
      return answer(received.length);
    },
  });
  cleanups.push(() => server.stop(true));
  return { received, url: `http://127.0.0.1:${server.port}/v1/logs` };
}

function createSender(url: string, limits: Partial<SenderLimits> = {}) {
  const warnings: string[] = [];
  const sender = new EventSender(
    { url, headers: new Headers({ Authorization: KEY }), resource: { 'service.name': 'test' } },
    (message) => warnings.push(message),
    { ...FAST, ...limits }
  );
  cleanups.push(() => sender.stop(0));
  return { sender, warnings };
}

const event = (name: string): EventRecord => ({
  name,
  time: Date.now(),
  severity: 'info',
  attributes: {},
});

async function until(done: () => boolean) {
  const deadline = Date.now() + 3_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('condition was not met in time');
    await Bun.sleep(5);
  }
}

describe('EventSender', () => {
  test('sends waiting events in order and in batches', async () => {
    const { received, url } = receiver(() => Response.json({}));
    const { sender } = createSender(url, { batchSize: 2 });
    for (const name of ['a', 'b', 'c']) sender.add(event(name));

    await until(() => received.length === 2);

    expect(received.map(({ names }) => names)).toEqual([['a', 'b'], ['c']]);
  });

  test('drops the oldest events when the queue is full and reports how many', async () => {
    const { received, url } = receiver(() => Response.json({}));
    const { sender } = createSender(url, { queueSize: 3 });
    for (const name of ['a', 'b', 'c', 'd', 'e']) sender.add(event(name));
    expect(sender.waiting).toBe(3);

    await until(() => received.length === 1);

    expect(received[0].names).toEqual(['c', 'd', 'e', 'events.dropped']);
    expect(received[0].dropped).toBe(2);
  });

  for (const status of [408, 429, 502, 503, 504])
    test(`retries the same batch after HTTP ${status}`, async () => {
      const { received, url } = receiver((request) =>
        request === 1 ? new Response('busy', { status }) : Response.json({})
      );
      const { sender, warnings } = createSender(url);
      sender.add(event('a'));

      await until(() => received.length === 2);

      expect(received.map(({ names }) => names)).toEqual([['a'], ['a']]);
      expect(warnings).toEqual([]);
    });

  test('waits as long as Retry-After asks', async () => {
    const { received, url } = receiver((request) =>
      request === 1
        ? new Response(null, { status: 429, headers: { 'Retry-After': '1' } })
        : Response.json({})
    );
    createSender(url).sender.add(event('a'));

    await until(() => received.length === 2);

    expect(received[1].at - received[0].at).toBeGreaterThanOrEqual(950);
  });

  for (const status of [302, 400, 401, 500])
    test(`gives up on a batch after HTTP ${status}`, async () => {
      const { received, url } = receiver((request) =>
        request === 1
          ? new Response(KEY, { status, headers: { Location: 'http://127.0.0.1:1/' } })
          : Response.json({})
      );
      const { sender, warnings } = createSender(url);
      sender.add(event('lost'));
      await until(() => received.length === 1);
      sender.add(event('next'));
      await until(() => received.length === 2);

      expect(received[1].names).toEqual(['next', 'events.dropped']);
      expect(received[1].dropped).toBe(1);
      expect(warnings).toEqual([`Events were not sent (HTTP ${status}). The app is not affected.`]);
    });

  test('warns once in ten minutes and never prints the key', async () => {
    const { received, url } = receiver(() => new Response(KEY, { status: 401 }));
    const { sender, warnings } = createSender(url);
    for (let round = 1; round <= 4; round++) {
      sender.add(event('refused'));
      await until(() => received.length >= round);
      await Bun.sleep(10);
    }

    expect(warnings).toHaveLength(1);
    expect(warnings.join()).not.toContain(KEY);
  });

  test('keeps the queue within its limit while the service hangs', async () => {
    const { received, url } = receiver(() => new Promise<Response>(() => {}));
    const { sender } = createSender(url, { queueSize: 50, batchSize: 10 });
    sender.add(event('first'));
    await until(() => received.length === 1);

    const startedAt = performance.now();
    for (let i = 0; i < 5_000; i++) sender.add(event(`e${i}`));

    expect(performance.now() - startedAt).toBeLessThan(100);
    expect(sender.waiting).toBe(50);
  });

  test('sends what is left when it stops', async () => {
    const { received, url } = receiver(() => Response.json({}));
    const { sender } = createSender(url, { intervalMs: 60_000, batchSize: 2 });
    for (const name of ['a', 'b', 'c']) sender.add(event(name));

    await sender.stop(1_000);

    expect(received.flatMap(({ names }) => names)).toEqual(['a', 'b', 'c']);
  });

  test('stops within its limit when the service hangs or asks for a long wait', async () => {
    const hanging = receiver(() => new Promise<Response>(() => {}));
    const busy = receiver(
      () => new Response(null, { status: 503, headers: { 'Retry-After': '50' } })
    );
    for (const { url, received } of [hanging, busy]) {
      const { sender } = createSender(url, { requestTimeoutMs: 60_000 });
      sender.add(event('a'));
      await until(() => received.length === 1);
      const startedAt = performance.now();

      await sender.stop(200);

      expect(performance.now() - startedAt).toBeLessThan(400);
    }
  });

  test('reports events the service accepted the request for but rejected', async () => {
    const { url } = receiver(() => Response.json({ partialSuccess: { rejectedLogRecords: '3' } }));
    const { sender, warnings } = createSender(url);
    sender.add(event('a'));

    await until(() => warnings.length === 1);

    expect(warnings).toEqual(['The log service rejected 3 events.']);
  });
});
