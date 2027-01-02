/* eslint-disable no-console */
import type { Server } from 'node:http';
import { resolve } from 'node:path';

const SHUTDOWN_LIMIT_MS = 8_000;
const EVENTS_LIMIT_MS = 1_000;

const ALL_FINISHED = 'all requests finished';

const running: { server?: Server } = {};
let stopping = false;

function closeWhenIdle(openServer: Server): Promise<string> {
  const closed = new Promise<string>((done) => openServer.close(() => done(ALL_FINISHED)));
  setInterval(() => openServer.closeIdleConnections(), 100);
  const limit = Bun.sleep(SHUTDOWN_LIMIT_MS).then(() => 'time limit reached');
  return Promise.race([closed, limit]);
}

async function sendLastEvents(finished: boolean, durationMs: number): Promise<void> {
  const stopEventStream = Reflect.get(globalThis, Symbol.for('allowealth.stopEventStream')) as
    ((outcome: 'success' | 'time_limit', durationMs: number) => Promise<void>) | undefined;
  if (!stopEventStream) return;
  await Promise.race([
    stopEventStream(finished ? 'success' : 'time_limit', durationMs),
    Bun.sleep(EVENTS_LIMIT_MS),
  ]);
}

async function stop(signal: NodeJS.Signals): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (!running.server) {
    console.log(`${signal} received before the server started.`);
    process.exit(0);
  }
  console.log(`${signal} received. Finishing open requests.`);
  const startedAt = performance.now();
  const result = await closeWhenIdle(running.server);
  await sendLastEvents(result === ALL_FINISHED, performance.now() - startedAt);
  console.log(`Server stopped: ${result}.`);
  process.exit(0);
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { startServer } = (await import(resolve('dist/server/entry.mjs'))) as {
  startServer: () => { server: { server: Server }; done: Promise<void> };
};
const started = startServer();
running.server = started.server.server;
started.done.catch((error) => {
  console.error(error);
  process.exit(1);
});
