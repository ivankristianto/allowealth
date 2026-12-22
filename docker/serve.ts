/* eslint-disable no-console */
import type { Server } from 'node:http';
import { resolve } from 'node:path';

const SHUTDOWN_LIMIT_MS = 8_000;

const running: { server?: Server } = {};
let stopping = false;

function closeWhenIdle(openServer: Server): Promise<string> {
  const closed = new Promise<string>((done) =>
    openServer.close(() => done('all requests finished'))
  );
  setInterval(() => openServer.closeIdleConnections(), 100);
  const limit = Bun.sleep(SHUTDOWN_LIMIT_MS).then(() => 'time limit reached');
  return Promise.race([closed, limit]);
}

async function stop(signal: NodeJS.Signals): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (!running.server) {
    console.log(`${signal} received before the server started.`);
    process.exit(0);
  }
  console.log(`${signal} received. Finishing open requests.`);
  console.log(`Server stopped: ${await closeWhenIdle(running.server)}.`);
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
