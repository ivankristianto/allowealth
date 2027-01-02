import { createLogger, observeProblems } from '@/lib/logger';
import { EventStreamConfigError, readEventStreamConfig } from './config';
import { callerLocation, errorFields } from './error-fields';
import { allowedAttributes, type EventFields, type EventName } from './fields';
import type { Severity } from './otlp';
import { EventSender } from './sender';

const OWN_LOG_TAG = 'event-stream';
const STOP_LIMIT_MS = 1_000;
const STOP_HOOK = Symbol.for('allowealth.stopEventStream');

const log = createLogger(OWN_LOG_TAG);

let sender: EventSender | null = null;
let started = false;
let requestFields: () => EventFields<'app.log'> = () => ({ actor: 'system' });
let failedOperation: () => string | undefined = () => undefined;

export function describeRequestsWith(
  fields: typeof requestFields,
  operation: typeof failedOperation
): void {
  requestFields = fields;
  failedOperation = operation;
}

export function eventsAreOn(): boolean {
  return sender !== null;
}

export function emitEvent<Name extends EventName>(
  name: Name,
  fields: EventFields<Name>,
  severity: Severity = 'info'
): void {
  sender?.add({
    name,
    time: Date.now(),
    severity,
    attributes: allowedAttributes(name, fields),
  });
}

export function emitFailure(error: unknown, errorId?: string): void {
  if (!sender) return;
  emitEvent(
    'operation.failed',
    { ...requestFields(), operation: failedOperation(), errorId, ...errorFields(error) },
    'error'
  );
}

function errorIn(args: unknown[]): unknown {
  for (const arg of args) {
    if (arg instanceof Error) return arg;
    const nested = (arg as { error?: unknown } | null | undefined)?.error;
    if (nested instanceof Error) return nested;
  }
  return undefined;
}

function connectLogger(): void {
  observeProblems({
    failure: emitFailure,
    log: ({ type, tag, args }) => {
      if (!sender || tag === OWN_LOG_TAG) return;
      emitEvent(
        'app.log',
        {
          ...requestFields(),
          logTag: tag,
          codeLocation: callerLocation(),
          ...errorFields(errorIn(args)),
        },
        type
      );
    },
  });
}

export function startEventStream(): boolean {
  if (started) return sender !== null;
  started = true;
  try {
    const config = readEventStreamConfig();
    sender = config && new EventSender(config, (message) => log.warn(message));
  } catch (error) {
    const reason = error instanceof EventStreamConfigError ? error.message : 'invalid settings';
    log.warn(`Events are off: ${reason}.`);
  }
  if (!sender) return false;
  connectLogger();
  Reflect.set(globalThis, STOP_HOOK, stopServerEvents);
  return true;
}

export async function stopEventStream(): Promise<void> {
  const stopping = sender;
  sender = null;
  started = false;
  observeProblems(null);
  Reflect.deleteProperty(globalThis, STOP_HOOK);
  await stopping?.stop(STOP_LIMIT_MS);
}

async function stopServerEvents(outcome: 'success' | 'time_limit', durationMs: number) {
  emitEvent('app.lifecycle', { actor: 'system', phase: 'stop', outcome, durationMs });
  await stopEventStream();
}
