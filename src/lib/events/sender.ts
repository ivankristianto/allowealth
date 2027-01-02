import { encodeLogs, type EventRecord } from './otlp';
import type { EventStreamConfig } from './config';

export interface SenderLimits {
  queueSize: number;
  batchSize: number;
  intervalMs: number;
  requestTimeoutMs: number;
  attempts: number;
  firstRetryMs: number;
  longestRetryMs: number;
  pauseAfterFailureMs: number;
  longestPauseMs: number;
  warningIntervalMs: number;
}

export const DEFAULT_LIMITS: SenderLimits = {
  queueSize: 2_000,
  batchSize: 200,
  intervalMs: 2_000,
  requestTimeoutMs: 10_000,
  attempts: 5,
  firstRetryMs: 1_000,
  longestRetryMs: 60_000,
  pauseAfterFailureMs: 30_000,
  longestPauseMs: 3_600_000,
  warningIntervalMs: 600_000,
};

const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);
const LONGEST_READ_RESPONSE = 10_000;

interface SendFailure {
  reason: string;
  retryable: boolean;
  retryAfterMs?: number;
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(ms, 0) : undefined;
}

async function rejectedRecords(response: Response): Promise<number> {
  const length = Number(response.headers.get('content-length'));
  if (!(length > 0 && length <= LONGEST_READ_RESPONSE)) {
    await response.body?.cancel();
    return 0;
  }
  const body = JSON.parse(await response.text()) as {
    partialSuccess?: { rejectedLogRecords?: number | string };
  } | null;
  return Number(body?.partialSuccess?.rejectedLogRecords) || 0;
}

export class EventSender {
  private queue: EventRecord[] = [];
  private dropped = 0;
  private draining: Promise<void> | null = null;
  private stopping = false;
  private pausedUntil = 0;
  private nextWarningAt = 0;
  private endWait: (() => void) | null = null;
  private readonly closed = new AbortController();
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly config: EventStreamConfig,
    private readonly warn: (message: string) => void,
    private readonly limits: SenderLimits = DEFAULT_LIMITS
  ) {
    this.timer = setInterval(() => {
      if (Date.now() >= this.pausedUntil) void this.drain();
    }, limits.intervalMs);
    this.timer.unref();
  }

  add(record: EventRecord): void {
    if (this.queue.length >= this.limits.queueSize) {
      this.queue.shift();
      this.dropped++;
    }
    this.queue.push(record);
  }

  get waiting(): number {
    return this.queue.length;
  }

  async stop(limitMs: number): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    this.endWait?.();
    let limit: ReturnType<typeof setTimeout> | undefined;
    const timeLimit = new Promise<void>((done) => {
      limit = setTimeout(done, limitMs);
    });
    const lastBatches = (async () => {
      await this.draining;
      await this.drain();
    })();
    await Promise.race([lastBatches, timeLimit]);
    clearTimeout(limit);
    this.closed.abort();
  }

  private drain(): Promise<void> {
    this.draining ??= this.sendQueue().finally(() => {
      this.draining = null;
    });
    return this.draining;
  }

  private async sendQueue(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.limits.batchSize);
      const reported = this.dropped;
      this.dropped = 0;
      const failure = await this.sendBatch(batch, reported);
      if (!failure) continue;
      this.dropped += reported + batch.length;
      this.pausedUntil =
        Date.now() +
        Math.min(
          Math.max(failure.retryAfterMs ?? 0, this.limits.pauseAfterFailureMs),
          this.limits.longestPauseMs
        );
      this.warnSparingly(`Events were not sent (${failure.reason}). The app is not affected.`);
      return;
    }
  }

  private async sendBatch(batch: EventRecord[], dropped: number): Promise<SendFailure | null> {
    const records = [...batch];
    if (dropped > 0) {
      records.push({
        name: 'events.dropped',
        time: Date.now(),
        severity: 'warn',
        attributes: { 'allowealth.actor.type': 'system', 'allowealth.dropped_count': dropped },
      });
    }
    const body = encodeLogs(this.config.resource, records);
    for (let attempt = 1; ; attempt++) {
      const failure = await this.post(body);
      if (!failure?.retryable || attempt >= this.limits.attempts || this.stopping) return failure;
      const backoff = this.limits.firstRetryMs * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4);
      const delay = failure.retryAfterMs ?? backoff;
      if (delay > this.limits.longestRetryMs) return failure;
      await this.wait(delay);
    }
  }

  private async post(body: string): Promise<SendFailure | null> {
    let response: Response;
    try {
      response = await fetch(this.config.url, {
        method: 'POST',
        headers: this.config.headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.any([
          AbortSignal.timeout(this.limits.requestTimeoutMs),
          this.closed.signal,
        ]),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return { reason: timedOut ? 'no answer in time' : 'no connection', retryable: true };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return {
        reason: `HTTP ${response.status}`,
        retryable: RETRYABLE_STATUSES.has(response.status),
        retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
      };
    }
    const rejected = await rejectedRecords(response).catch(() => 0);
    if (rejected > 0) this.warnSparingly(`The log service rejected ${rejected} events.`);
    return null;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.endWait?.(), ms);
      timer.unref();
      this.endWait = () => {
        clearTimeout(timer);
        this.endWait = null;
        resolve();
      };
    });
  }

  private warnSparingly(message: string): void {
    if (Date.now() < this.nextWarningAt) return;
    this.nextWarningAt = Date.now() + this.limits.warningIntervalMs;
    this.warn(message);
  }
}
