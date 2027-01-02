import { afterEach, describe, expect, test } from 'bun:test';
import { setTestEnv } from '@/lib/env';
import { APP_VERSION } from '@/lib/version';
import { readEventStreamConfig } from './config';

afterEach(() => setTestEnv(null));

const ENDPOINT = 'http://logs.example:5080/api/default';

function configFor(env: Record<string, string>) {
  setTestEnv(env);
  return readEventStreamConfig();
}

describe('readEventStreamConfig', () => {
  test('is off without an endpoint, with an empty one, and when the SDK is disabled', () => {
    expect(configFor({})).toBeNull();
    expect(configFor({ OTEL_EXPORTER_OTLP_ENDPOINT: ' ' })).toBeNull();
    expect(
      configFor({ OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_SDK_DISABLED: 'TRUE' })
    ).toBeNull();
  });

  test('adds the logs path to the shared endpoint only', () => {
    expect(configFor({ OTEL_EXPORTER_OTLP_ENDPOINT: `${ENDPOINT}/` })?.url).toBe(
      `${ENDPOINT}/v1/logs`
    );
    expect(
      configFor({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://ignored.example',
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'https://logs.example/custom',
      })?.url
    ).toBe('https://logs.example/custom');
  });

  test('decodes headers and lets the logs headers win', () => {
    const headers = configFor({
      OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
      OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Basic%20YTpiPT0=, stream-name=shared',
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: 'stream-name=allowealth',
    })!.headers;

    expect(headers.get('authorization')).toBe('Basic YTpiPT0=');
    expect(headers.get('stream-name')).toBe('allowealth');
    expect(headers.get('content-type')).toBe('application/json');
  });

  test('names the service, its version and its environment', () => {
    expect(
      configFor({
        OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
        OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment.name=staging,service.name=ignored',
        OTEL_SERVICE_NAME: 'family-books',
      })?.resource
    ).toEqual({
      'service.name': 'family-books',
      'service.version': APP_VERSION,
      'deployment.environment.name': 'staging',
    });
  });

  const wrongSettings: Array<Record<string, string>> = [
    { OTEL_EXPORTER_OTLP_ENDPOINT: 'not a url s3cret' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: 'file:///s3cret' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: 'https://user:s3cret@logs.example' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS: 's3cret' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS: 'a=s3cret%' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS: 'a=s3cret%0Ax' },
    { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS: 'a b=s3cret' },
  ];
  for (const [index, env] of wrongSettings.entries())
    test(`refuses wrong settings ${index + 1} without repeating them`, () => {
      let message = '';
      try {
        configFor(env);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toMatch(/^OTEL_/);
      expect(message).not.toContain('s3cret');
    });
});
