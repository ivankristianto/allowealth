import { createLogger } from '@/lib/logger';
import { describeCacheError } from './log-error';

const log = createLogger('cache:redis');

type RedisClient = InstanceType<typeof Bun.RedisClient>;

const CONNECT_LIMIT_MS = 1_000;
const REPLY_LIMIT_MS = 2_000;
const RETRY_WAIT_MS = 1_000;

export class RedisUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedisUnavailableError';
  }
}

/**
 * Opens a new client on demand after an outage. Bun's own reconnect stops for good
 * after `maxRetries`: https://bun.com/docs/runtime/redis#reconnection-behavior
 */
export class RedisConnection {
  private client: RedisClient;
  private opening: Promise<RedisClient> | null = null;
  private retryAt = 0;
  private reportedDown = false;

  constructor(private readonly url: string) {
    this.client = this.createClient();
  }

  async run<T>(command: (client: RedisClient) => Promise<T>): Promise<T> {
    const client = await this.connectedClient();
    try {
      return await withLimit(command(client), REPLY_LIMIT_MS, 'Redis did not reply in time');
    } catch (error) {
      if (error instanceof RedisUnavailableError) {
        this.pauseRetries(client);
      } else if (client.connected) {
        throw error;
      }
      this.reportDown(error);
      throw asUnavailable(error);
    }
  }

  private connectedClient(): Promise<RedisClient> {
    if (this.client.connected) return Promise.resolve(this.client);
    if (this.opening) return this.opening;
    if (performance.now() < this.retryAt) {
      return Promise.reject(new RedisUnavailableError('Redis is unavailable'));
    }

    this.opening = this.open().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private createClient(): RedisClient {
    return new Bun.RedisClient(this.url, { autoReconnect: false });
  }

  private async open(): Promise<RedisClient> {
    const client = this.createClient();

    try {
      await withLimit(client.ping(), CONNECT_LIMIT_MS, 'Redis did not connect in time');
    } catch (error) {
      this.pauseRetries(client);
      this.reportDown(error);
      throw asUnavailable(error);
    }

    this.client = client;
    if (this.reportedDown) {
      this.reportedDown = false;
      log.warn('Redis is available again');
    }
    return client;
  }

  private pauseRetries(failedClient: RedisClient): void {
    failedClient.close();
    this.retryAt = performance.now() + RETRY_WAIT_MS;
  }

  private reportDown(error: unknown): void {
    if (this.reportedDown) return;
    this.reportedDown = true;
    log.warn('Redis is unavailable:', describeCacheError(error));
  }
}

function asUnavailable(error: unknown): RedisUnavailableError {
  return error instanceof RedisUnavailableError
    ? error
    : new RedisUnavailableError(describeCacheError(error));
}

async function withLimit<T>(work: Promise<T>, limitMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    const expire = () => reject(new RedisUnavailableError(message));
    const allowPendingReplies = () => {
      timer = setTimeout(expire, limitMs / 2);
    };
    timer = setTimeout(allowPendingReplies, limitMs / 2);
  });

  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}
