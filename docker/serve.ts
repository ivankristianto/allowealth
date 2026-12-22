/* eslint-disable no-console */
import type { Server } from 'node:http';
import { resolve } from 'node:path';

const SHUTDOWN_LIMIT_MS = 8_000;

function closeWhenIdle(server: Server): Promise<string> {
  const closed = new Promise<string>((done) => server.close(() => done('all requests finished')));
  setInterval(() => server.closeIdleConnections(), 100);
  const limit = Bun.sleep(SHUTDOWN_LIMIT_MS).then(() => 'time limit reached');
  return Promise.race([closed, limit]);
}

process.env.ASTRO_NODE_AUTOSTART = 'disabled';
const { startServer } = (await import(resolve('dist/server/entry.mjs'))) as {
  startServer: () => { server: { server: Server }; done: Promise<void> };
};
const { server, done } = startServer();
done.catch((error) => {
  console.error(error);
  process.exit(1);
});

let stopping = false;
async function stop(signal: NodeJS.Signals): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received. Finishing open requests.`);
  console.log(`Server stopped: ${await closeWhenIdle(server.server)}.`);
  process.exit(0);
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
