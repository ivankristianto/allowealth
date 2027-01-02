import { getEnv } from '@/lib/env';
import { APP_VERSION } from '@/lib/version';

const SIGNAL_PATH = '/v1/logs';

export interface EventStreamConfig {
  url: string;
  headers: Headers;
  resource: Record<string, string>;
}

export class EventStreamConfigError extends Error {
  override name = 'EventStreamConfigError';
}

function parsePairs(value: string | undefined, variable: string): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const item of (value ?? '').split(',')) {
    if (!item.trim()) continue;
    const separator = item.indexOf('=');
    if (separator < 1) {
      throw new EventStreamConfigError(`${variable} must be a list of key=value pairs`);
    }
    try {
      pairs[item.slice(0, separator).trim()] = decodeURIComponent(item.slice(separator + 1).trim());
    } catch {
      throw new EventStreamConfigError(`${variable} has a value that is not percent-encoded`);
    }
  }
  return pairs;
}

function parseEndpoint(): string | null {
  const own = getEnv('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT')?.trim();
  const shared = getEnv('OTEL_EXPORTER_OTLP_ENDPOINT')?.trim();
  if (!own && !shared) return null;
  const variable = own ? 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT' : 'OTEL_EXPORTER_OTLP_ENDPOINT';
  const url = URL.parse(own || shared!);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new EventStreamConfigError(`${variable} must be an http(s) URL without a login in it`);
  }
  if (!own) url.pathname = url.pathname.replace(/\/+$/, '') + SIGNAL_PATH;
  return url.href;
}

function parseHeaders(): Headers {
  const variables = ['OTEL_EXPORTER_OTLP_HEADERS', 'OTEL_EXPORTER_OTLP_LOGS_HEADERS'];
  const headers = new Headers();
  for (const variable of variables) {
    for (const [name, value] of Object.entries(parsePairs(getEnv(variable), variable))) {
      try {
        headers.set(name, value);
      } catch {
        throw new EventStreamConfigError(`${variable} has a name or value HTTP does not allow`);
      }
    }
  }
  headers.set('Content-Type', 'application/json');
  return headers;
}

export function readEventStreamConfig(): EventStreamConfig | null {
  if (getEnv('OTEL_SDK_DISABLED')?.trim().toLowerCase() === 'true') return null;
  const url = parseEndpoint();
  if (!url) return null;
  const attributes = parsePairs(getEnv('OTEL_RESOURCE_ATTRIBUTES'), 'OTEL_RESOURCE_ATTRIBUTES');
  return {
    url,
    headers: parseHeaders(),
    resource: {
      'deployment.environment.name': getEnv('NODE_ENV') || 'development',
      'service.name': 'allowealth',
      ...attributes,
      ...(getEnv('OTEL_SERVICE_NAME') && { 'service.name': getEnv('OTEL_SERVICE_NAME')! }),
      'service.version': APP_VERSION,
    },
  };
}
