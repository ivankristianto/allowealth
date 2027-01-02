---
title: 'Self-host: event log'
description: Send events about errors and slow pages to your own log service, and see exactly what is sent.
audience:
  - admin
  - developer
---

Allowealth can send events about how it is working to a log service that you choose: which requests failed or were slow, which saves were refused, and whether a transfer moved both balances. **This is off by default. Nothing is sent unless you set an endpoint.** The events go only to that endpoint, never to the Allowealth project.

Any service that accepts [OpenTelemetry logs over HTTP](https://opentelemetry.io/docs/specs/otlp/#otlphttp) as JSON works. It was tested with a local [OpenObserve](https://openobserve.ai/docs/ingestion/logs/otlp/) v1.3.0.

| Variable                                                        | Purpose                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                                   | Base URL of the service. Allowealth adds `/v1/logs`                                                           |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`                              | Full URL for logs, used as it is. Wins over the variable above                                                |
| `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_LOGS_HEADERS` | `name=value` pairs with commas between them, for example the key. Percent-encode the values: a space is `%20` |
| `OTEL_RESOURCE_ATTRIBUTES`                                      | Labels for every event, for example `deployment.environment.name=production`                                  |
| `OTEL_SERVICE_NAME`                                             | Service name, `allowealth` by default                                                                         |
| `OTEL_SDK_DISABLED`                                             | `true` turns the events off and keeps the other settings                                                      |

Example for OpenObserve:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://openobserve:5080/api/default
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20<base64 of name:token>,stream-name=allowealth
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
```

After a change, run the `up -d` command again. To turn the events off, remove the endpoint and do the same.

### What is sent

| Event                 | When                                                                                        | Fields                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `http.request`        | Every page or API request that reaches the app, except `/api/ready` and static files        | Status, duration, and whether the answer was a page, part of a page or API data                                      |
| `operation.completed` | A transaction or transfer was created, edited or deleted, or an account balance was updated | Operation, kind of record (transaction, transfer or account), IDs of up to 20 changed records, and the effects below |
| `operation.refused`   | One of those, an agent tool call, a Google sign-in or a request with a token was refused    | Operation, status, reason code and the names of the invalid fields, never their values                               |
| `operation.failed`    | The app caught an unexpected error                                                          | Operation, error ID and error details                                                                                |
| `app.log`             | The app logged another warning or error                                                     | The part of the app, the place in the code and error details                                                         |
| `app.lifecycle`       | The database check at startup ended, or the server started or stopped                       | Phase, outcome, duration and, after a failure, error details                                                         |
| `events.dropped`      | Earlier events could not be sent                                                            | How many                                                                                                             |

- **Every event** has a time, a severity, the service name, the app version, the environment name and your labels. The environment name is `NODE_ENV`, unless you set `deployment.environment.name`. It also says who acted: a signed-in user, an app password, a connected app, nobody signed in, or the system.
- **Events from a request** also have the request ID, the HTTP method, the route pattern such as `/accounts/[id]`, the workspace ID and the user ID. For app passwords and connected apps they have the token's ID and the first 40 characters of its name.
- **Agent tool calls** through `/api/mcp` have the name of the tool, or `unknown` for a name that Allowealth does not have. Tools that save use the same operation as the API, such as `transaction.create`. All other tools use `mcp.call`, and a successful read has no event of its own. A refused tool call has no status, because the HTTP answer is still 200: look at the reason code. The arguments are never sent.
- **Google sign-ins that fail** have the operation `sign_in.google`. For connecting Google in Settings it is `sign_in.connect_google`. Both have a reason code from a fixed list, such as `ACCESS_DENIED` or `STATE_MISMATCH`. Any other reason is sent as `UNKNOWN_ERROR`.
- **Error details** are the error type, the error code and the type of the error that caused it. They also have up to 15 places in the code, with function names. The error message is never sent.
- **Effects** say what changed: `transaction_created`, `transaction_updated`, `transaction_deleted`, `balance_updated`, `retry_reused` (a repeated save returned the first one), `rows_changed` and `rows_failed` for bulk changes, and for a transfer `source_balance_moved`, `destination_balance_moved`, `source_already_counted` and `destination_already_counted`.

For a saved, edited or repeated transfer, `source_balance_moved: true` means that the transfer counts in the balance of the account the money left. For a deleted one, it means that the balance was put back. `source_already_counted: true` means that the balance was recorded on or after the transfer date, so the transfer did not change it. Bulk changes report only the counts, not the balances.

Email addresses, IP addresses, links with `://` or `?`, and strings of 20 or more characters without a space are removed from token names. The rest of what you typed there is sent, so keep private details out of token names.

Allowealth never sends:

- amounts or balances
- account or category names, descriptions, notes or search text
- email addresses or IP addresses
- passwords, tokens or cookies
- request or response bodies, full URLs or query strings

Some errors are handled by the sign-in library or the web framework. They appear only in the server log. The reason code of a failed Google sign-in is the exception.

### When the log service is down

Events wait in memory and are sent every 2 seconds. Requests never wait for them. At most 2,000 events wait; after that the oldest are dropped and counted. Allowealth tries a batch up to five times, then drops it and writes at most one warning every 10 minutes to its own log. The key is never written to the log.

### Request IDs

Every page and API response from the app has an `X-Request-Id` header, with events on or off. `/api/ready`, static files and requests that are rejected before they reach the app, such as malformed URLs, do not have one. The same ID is in the server log as `request_id`, so you can find the log lines for a failed request. A caller that sends a valid [`traceparent`](https://www.w3.org/TR/trace-context/#traceparent-header) header gets its own trace ID back.
