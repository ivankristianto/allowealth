# ADR 009: Logger Abstraction Layer

## Status

Accepted

> **Note — 2026-10-24.** The Cloudflare Workers deployment this ADR refers to
> was removed; the app is now self-hosted on Bun. The decision still holds,
> and the Workers references below are historical context.

## Context

The application previously relied on ad-hoc `console.log`, `console.warn`, and `console.error` calls for server-side logging. This approach has several drawbacks:

1. **Lack of Structure**: Logs are plain text, making them difficult to parse and query in production environments like Cloudflare Workers.
2. **Inconsistent Tagging**: Prefixes like `[ServiceName]` were manually added, leading to inconsistencies.
3. **Environment Differences**: Pretty-printing in development and structured logging in production required manual logic across the codebase.
4. **Visibility**: Cloudflare Workers Logs provide better observability when logs are structured as JSON and use proper severity levels.

## Decision

Implement a structured Logger Abstraction Layer using `consola` to provide consistent, leveled, and tagged logging across all server-side modules.

### 1. Architecture Components

- **Logger Module (`src/lib/logger.ts`)**: A thin wrapper around `consola/core`.
- **JSON Reporter**: Production reporter that outputs structured JSON. Cloudflare Workers auto-indexes these JSON fields for easy querying.
- **Pretty Reporter**: Development reporter that outputs human-readable, bracket-prefixed logs (e.g., `[database] connection established`).
- **Tagged Loggers**: Each module/service creates its own logger via `createLogger(tag)`, ensuring all logs from that module are consistently tagged.

### 2. Implementation Pattern

Services and middleware should instantiate a logger with a specific tag:

```typescript
import { createLogger } from '@/lib/logger';

const log = createLogger('database');

// Usage
log.info('connection established');
log.warn('query taking longer than expected');
log.error('connection failed', error);
```

### 3. Log Levels

- **info**: General operational information (e.g., service start, connection established).
- **warn**: Non-critical issues that don't stop the application but should be investigated.
- **error**: Critical issues that require immediate attention (e.g., database connection failure, auth error).
- **debug**: Detailed information for troubleshooting, typically disabled in production.

### 4. Request IDs and the event stream

`src/lib/events/` gives every request an ID. The JSON reporter writes it as `request_id`, and the response carries it as `X-Request-Id`.

When an operator sets an OpenTelemetry endpoint, a second reporter passes warnings and errors to the event stream, and `logError` passes the error with its ID. The stream sends only the fields listed in `src/lib/events/fields.ts`, never log text or error messages. `src/lib/events/operations.ts` lists the routes and agent tools that report an operation, the auth route reports failed Google sign-ins with `recordRefusal`, and services describe what changed with `recordOutcome`.

The stream has its own small OTLP JSON sender. The official [`@opentelemetry/sdk-logs`](https://github.com/open-telemetry/opentelemetry-js) 3.2.0 batched, retried and flushed on Bun 1.4.4, but it drops the newest events without a report when its queue is full, and it does not retry HTTP 408.

### 5. Integration with Cloudflare Workers

The logger routes JSON output to the appropriate `console` method (`console.log`, `console.warn`, `console.error`) based on the log level. This ensures that Cloudflare Workers Logs correctly identifies and displays log severity.

## Consequences

### Positive

- **Observability**: Structured JSON logs allow for powerful querying and filtering in the Cloudflare dashboard.
- **Consistency**: All server-side logs follow the same format and tagging convention.
- **Developer Experience**: Pretty-printed logs in development maintain the familiar bracketed prefix style while providing cleaner output.
- **Maintainability**: Centralized logging logic makes it easy to change reporters or add transports (e.g., Sentry) in the future.

### Negative

- **Dependency**: Adds `consola` as a dependency.
- **Usage Requirement**: Developers must remember to use `createLogger` instead of `console.log`.

## Future Considerations

- Global log level configuration via environment variables.

## References

- **Implementation**: `src/lib/logger.ts`
- **Design Document**: `docs/done/2026-02-04-logger-abstraction.md`
- **Library**: [Consola](https://github.com/unjs/consola)
