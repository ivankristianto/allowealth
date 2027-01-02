import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

interface WorkerMessage {
  source: { id: string };
  data: { type: string; grant?: string };
  ports: unknown[];
}

interface WorkerFetch {
  clientId: string;
  request: Request;
  respondWith(response: Promise<Response>): void;
}

test('revoking a view aborts a protected body after its headers were forwarded', async () => {
  let message: ((event: WorkerMessage) => void) | undefined;
  let intercept: ((event: WorkerFetch) => void) | undefined;
  const origin = 'http://localhost';
  runInNewContext(readFileSync('public/app-lock-worker.js', 'utf8'), {
    self: {
      location: new URL(origin),
      addEventListener(type: string, listener: never) {
        if (type === 'message') message = listener;
        if (type === 'fetch') intercept = listener;
      },
    },
    URL,
    Request,
    Response,
    Headers,
    AbortController,
    AbortSignal,
    setTimeout,
    caches: { keys: async () => [], has: async () => false },
    fetch(request: Request) {
      const stream = new ReadableStream({
        start(controller) {
          request.signal.addEventListener('abort', () => controller.error(request.signal.reason));
        },
      });
      return Promise.resolve(new Response(stream));
    },
  });

  const clientId = 'synthetic-view';
  message!({
    source: { id: clientId },
    data: { type: 'app-lock-grant', grant: 'synthetic-grant' },
    ports: [],
  });
  const response = await new Promise<Response>((resolve) => {
    intercept!({
      clientId,
      request: new Request(origin + '/api/accounts'),
      respondWith: resolve,
    });
  });
  expect(response.status).toBe(200);
  const body = response.text();
  message!({ source: { id: clientId }, data: { type: 'app-lock-revoke' }, ports: [] });
  await expect(body).rejects.toMatchObject({ name: 'AbortError' });
});
