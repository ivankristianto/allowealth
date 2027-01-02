/**
 * Structured Logger
 *
 * Wraps consola to provide tagged, leveled logging that outputs
 * structured JSON in production (for log aggregation)
 * and pretty-printed output in development.
 *
 * Usage:
 *   import { createLogger } from '@/lib/logger';
 *   const log = createLogger('database');
 *   log.info('connection established');
 *   log.error('query failed', error);
 */

/* eslint-disable no-console -- Logger is the console wrapper; direct console calls are intentional */
import { createConsola, type LogObject } from 'consola/core';
import { getEnv } from '@/lib/env';

const isDev =
  (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'development') ||
  (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development');
// Bun test does not set import.meta.env.MODE; it sets process.env.NODE_ENV instead.
const isTest =
  (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
  (typeof process !== 'undefined' &&
    (process.env?.NODE_ENV === 'test' || process.env?.BUN_ENV === 'test'));

/**
 * Map standard log level names to consola numeric levels.
 * Consola levels: 0=fatal/error, 1=warn, 2=log, 3=info, 4=debug, 5=trace
 */
const LOG_LEVEL_MAP: Record<string, number> = {
  silent: -999,
  fatal: 0,
  error: 0,
  warn: 1,
  log: 2,
  info: 3,
  debug: 4,
  trace: 5,
  verbose: 5,
};

export function resolveLogLevel(): number {
  const envLevel = getEnv('LOG_LEVEL');
  if (envLevel && envLevel.toLowerCase() in LOG_LEVEL_MAP) {
    return LOG_LEVEL_MAP[envLevel.toLowerCase()];
  }
  // Dev/test: debug (4) — show everything for diagnostics
  // Production: warn (1) — only warn/error/fatal
  return isDev || isTest ? 4 : 1;
}

const MAX_CAUSE_DEPTH = 3;

/** Plain-object copy of an Error; JSON.stringify drops its non-enumerable fields otherwise. */
export function serializeError(error: Error, depth = 0): Record<string, unknown> {
  const serialized: Record<string, unknown> = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };
  const code = (error as { code?: unknown }).code;
  if (code !== undefined) serialized.code = code;
  if (error.cause !== undefined) {
    serialized.cause =
      error.cause instanceof Error
        ? depth < MAX_CAUSE_DEPTH
          ? serializeError(error.cause, depth + 1)
          : `${error.cause.name}: ${error.cause.message}`
        : error.cause;
  }
  return serialized;
}

function errorReplacer(_key: string, value: unknown): unknown {
  return value instanceof Error ? serializeError(value) : value;
}

// Logs keep SQL text and stacks, but never bound values (Drizzle appends them after "params: "),
// credentials or password hashes. The params pattern stops at a JSON-escaped newline so stacks survive.
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/params: (?:[^"\\\n]|\\(?!n)[\s\S])*/g, 'params: [REDACTED]'],
  [
    /\b(postgres(?:ql)?|mysql|rediss?|sqlite|libsql|https?):\/\/[^\s:@/]*:[^\s@/]+@/gi,
    '$1://[REDACTED]@',
  ],
  [/\$argon2(?:id|i|d)\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+/g, '[REDACTED]'],
  [/\$pbkdf2-sha256\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+/g, '[REDACTED]'],
  [/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/g, '[REDACTED]'],
  [/\baw_pat_[A-Za-z0-9_-]+/g, 'aw_pat_[REDACTED]'],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]'],
];

export function redactSecrets(input: string): string {
  return SECRET_PATTERNS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    input
  );
}

export interface ProblemObserver {
  failure(error: unknown, errorId: string): void;
  log(entry: { type: 'warn' | 'error' | 'fatal'; tag: string; args: unknown[] }): void;
}

let problemObserver: ProblemObserver | null = null;
let currentRequestId: () => string | undefined = () => undefined;

export function observeProblems(observer: ProblemObserver | null): void {
  problemObserver = observer;
}

export function describeRequests(requestId: typeof currentRequestId): void {
  currentRequestId = requestId;
}

const errorLogTag = 'error';

const problemReporter = {
  log({ type, tag, args }: LogObject) {
    if (type !== 'warn' && type !== 'error' && type !== 'fatal') return;
    if (tag === errorLogTag) return;
    problemObserver?.log({ type, tag, args });
  },
};

function stringifyArg(arg: unknown): string {
  if (arg === null || arg === undefined) return String(arg);
  if (typeof arg === 'object') {
    try {
      return JSON.stringify(arg, errorReplacer);
    } catch {
      return String(arg);
    }
  }
  return String(arg);
}

function formatPrettyArg(arg: unknown, depth = 0): string {
  if (!(arg instanceof Error)) return stringifyArg(arg);
  const code = (arg as { code?: unknown }).code;
  let output = arg.stack ?? `${arg.name}: ${arg.message}`;
  if (code !== undefined) output += ` [code=${String(code)}]`;
  if (arg.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    output += `\nCaused by: ${formatPrettyArg(arg.cause, depth + 1)}`;
  }
  return output;
}

/** One JSON object per line, so log aggregators can index the fields. */
const jsonReporter = {
  log(logObj: LogObject) {
    const errors = logObj.args.filter((arg): arg is Error => arg instanceof Error);
    const entry: Record<string, unknown> = {
      level: logObj.type,
      tag: logObj.tag || undefined,
      request_id: currentRequestId(),
      message: logObj.args
        .map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : stringifyArg(arg)))
        .join(' '),
      error:
        errors.length === 0
          ? undefined
          : errors.length === 1
            ? serializeError(errors[0])
            : errors.map((error) => serializeError(error)),
      timestamp: new Date().toISOString(),
    };

    Object.keys(entry).forEach((k) => {
      if (entry[k] === undefined) delete entry[k];
    });

    const json = redactSecrets(JSON.stringify(entry));

    // Route to the matching console method so log collectors capture severity
    switch (logObj.type) {
      case 'error':
      case 'fatal':
        console.error(json);
        break;
      case 'warn':
        console.warn(json);
        break;
      default:
        console.log(json);
    }
  },
};

/**
 * Pretty reporter for development — human-readable bracket-prefixed output.
 * Matches the existing [ServiceName] convention used across the codebase.
 */
const prettyReporter = {
  log(logObj: LogObject) {
    const prefix = logObj.tag ? `[${logObj.tag}]` : '';
    const message = logObj.args.map((arg) => formatPrettyArg(arg)).join(' ');
    const output = redactSecrets(prefix ? `${prefix} ${message}` : message);

    switch (logObj.type) {
      case 'error':
      case 'fatal':
        console.error(output);
        break;
      case 'warn':
        console.warn(output);
        break;
      case 'debug':
      case 'trace':
        console.log(output);
        break;
      default:
        console.log(output);
    }
  },
};

const baseLogger = createConsola({
  reporters: [isDev ? prettyReporter : jsonReporter, problemReporter],
  level: resolveLogLevel(),
});

/**
 * Create a tagged logger for a specific module/service.
 *
 * @param tag - Module identifier (e.g., 'database', 'auth', 'cache')
 * @returns A consola instance with the tag set
 *
 * @example
 * const log = createLogger('database');
 * log.info('dialect=sqlite');
 * log.error('connection failed', error);
 */
export function createLogger(tag: string) {
  return baseLogger.withTag(tag);
}

/**
 * Root logger instance (no tag) for one-off logging.
 * Prefer createLogger('tag') for module-specific logging.
 */
export const logger = baseLogger;

const errorLog = baseLogger.withTag(errorLogTag);

/** Internals to strip from error text before it reaches a client. Server logs keep them. */
const SENSITIVE_PATTERNS = [
  // File paths
  /\/?[\w\/]+\/(src|lib|services|pages|db)\/[\w\/\-\.]+/gi,
  // Stack trace line numbers and file references
  /\s+at\s+[\w\.<>]+(\/[\w\/\-\.]+)?:\d+:\d+/g,
  // Database connection strings and credentials
  /(mysql|postgres(?:ql)?|sqlite):\/\/[^:]+:[^@]+@[^/]+\/\w+/gi,
  /SQL(Error|ITE)?[_ ]?(ERROR)?[:\s]?.{1,100}?(?=[\s\n]|$)/gi,
  // Drizzle/Database error codes
  /constraint\s+\w+\s+violation/gi,
  /UNIQUE\s+constraint\s+failed/gi,
  // Internal error codes that expose implementation
  /ERR_(INTERNAL|DATABASE|CONFIG)_[A-Z0-9_]+/gi,
  // Node.js internal errors
  /Node\.js\s+\d+\s+mb_rss=\d+/g,
  /heap\s+total=\d+,\s+used=\d+/g,
];

const INTERNAL_ERROR_MESSAGES = [
  'undefined',
  'null',
  '[object Object]',
  'constructor',
  'prototype',
  '__proto__',
];

/** Error information safe to show a client */
export interface SanitizedError {
  /** Safe error message (generic, no internal details) */
  message: string;
  /** Error name/type (e.g., 'Error', 'TypeError') */
  name: string;
  isKnownError: boolean;
  /** Additional context about where the error occurred (without paths) */
  context?: string;
}

/** Redact internals from an error for an API response. Never use it on server logs. */
export function sanitizeError(error: unknown, context?: string): SanitizedError {
  if (error === null || error === undefined) {
    return {
      message: 'An unknown error occurred',
      name: 'UnknownError',
      isKnownError: false,
      context,
    };
  }

  let errorMessage: string;
  let errorName: string;
  let errorStack: string | undefined;

  if (error instanceof Error) {
    errorMessage = error.message;
    errorName = error.name;
    errorStack = error.stack;
  } else if (typeof error === 'string') {
    errorMessage = error;
    errorName = 'Error';
  } else if (typeof error === 'object') {
    const errorObj = error as Record<string, unknown>;
    errorMessage = String(errorObj.message ?? errorObj.error ?? JSON.stringify(error));
    errorName = String(errorObj.name ?? errorObj.code ?? 'Error');
  } else {
    errorMessage = String(error);
    errorName = 'Error';
  }

  let sanitizedMessage = sanitizeString(errorMessage);

  if (!sanitizedMessage || sanitizedMessage.length < 3) {
    sanitizedMessage = 'An unexpected error occurred';
  }

  const knownErrorNames = [
    'Error',
    'TypeError',
    'RangeError',
    'ReferenceError',
    'SyntaxError',
    'EvalError',
    'URIError',
  ];
  const isKnownError = knownErrorNames.includes(errorName) || !errorStack;

  return {
    message: sanitizedMessage,
    name: errorName,
    isKnownError,
    context,
  };
}

function sanitizeString(input: string): string {
  let result = input;

  for (const pattern of SENSITIVE_PATTERNS) {
    result = result.replace(pattern, '[REDACTED]');
  }

  result = result.replace(/\s+/g, ' ').trim();

  if (INTERNAL_ERROR_MESSAGES.includes(result.toLowerCase())) {
    return 'An internal error occurred';
  }

  return result;
}

/**
 * Log the full error (stack, cause, SQL) server-side, with secrets redacted.
 * @returns A short id to hand the client, so a report can be matched to this log line
 */
export function logError(message: string, error: unknown): string {
  const errorId = crypto.randomUUID().slice(0, 8);
  if (import.meta.env.MODE !== 'test') {
    errorLog.error(`${message} (errorId=${errorId})`, error);
  }
  problemObserver?.failure(error, errorId);
  return errorId;
}

/** Redacted error message for an API response */
export function getSafeErrorMessage(error: unknown): string {
  const sanitized = sanitizeError(error);
  return sanitized.message;
}
