import { afterEach, describe, expect, it } from 'bun:test';
import { RedisDriver } from './redis';

type Mode = 'answering' | 'rejecting' | 'silent';

const REPLIES: Record<string, string> = {
  HELLO: '%1\r\n+server\r\n+redis\r\n',
  PING: '+PONG\r\n',
  GET: '$8\r\n"stored"\r\n',
};
const REJECTED_REPLY = '-WRONGPASS invalid username-password pair or user is disabled.\r\n';
const TIME_TO_FAIL_MS = 4_000;
const TIME_TO_RECOVER_MS = 5_000;

function startFakeRedis(initialMode: Mode) {
  let mode = initialMode;
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data(socket, chunk) {
        if (mode === 'silent') return;
        for (const [, command] of chunk.toString().matchAll(/\b(HELLO|PING|GET)\r\n/g)) {
          socket.write(mode === 'rejecting' ? REJECTED_REPLY : REPLIES[command]);
        }
      },
    },
  });
  return {
    url: `redis://:demo@127.0.0.1:${server.port}`,
    switchTo: (next: Mode) => {
      mode = next;
    },
    stop: () => server.stop(true),
  };
}

let redis: ReturnType<typeof startFakeRedis>;

async function outcome(driver: RedisDriver): Promise<string> {
  const read = driver.get<string>('key').catch(() => 'failed');
  const limit = Bun.sleep(TIME_TO_FAIL_MS).then(() => 'still waiting');
  return (await Promise.race([read, limit])) ?? 'missing';
}

async function outcomeAfterRecovery(driver: RedisDriver): Promise<string> {
  const deadline = performance.now() + TIME_TO_RECOVER_MS;
  let last = await outcome(driver);
  while (last !== 'stored' && performance.now() < deadline) {
    await Bun.sleep(100);
    last = await outcome(driver);
  }
  return last;
}

afterEach(() => {
  redis.stop();
});

describe('RedisDriver after an outage', () => {
  it('connects again after a failure that ends the retries of the Bun client', async () => {
    redis = startFakeRedis('rejecting');
    const driver = new RedisDriver(redis.url, 60, { strict: true });
    expect(await outcome(driver)).toBe('failed');

    redis.switchTo('answering');

    expect(await outcomeAfterRecovery(driver)).toBe('stored');
  }, 15_000);

  it('fails a command that gets no reply and works again once replies return', async () => {
    redis = startFakeRedis('answering');
    const driver = new RedisDriver(redis.url, 60, { strict: true });
    expect(await outcome(driver)).toBe('stored');

    redis.switchTo('silent');
    expect(await outcome(driver)).toBe('failed');

    redis.switchTo('answering');

    expect(await outcomeAfterRecovery(driver)).toBe('stored');
  }, 15_000);
});
