export type AttributeValue = string | number | boolean | string[];
export type Severity = 'info' | 'warn' | 'error' | 'fatal';

export interface EventRecord {
  name: string;
  time: number;
  severity: Severity;
  attributes: Record<string, AttributeValue>;
}

const SEVERITY_NUMBERS: Record<Severity, number> = { info: 9, warn: 13, error: 17, fatal: 21 };

function encodeValue(value: AttributeValue): Record<string, unknown> {
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'string') return { stringValue: value };
  return Number.isSafeInteger(value) ? { intValue: String(value) } : { doubleValue: value };
}

const encodeAttributes = (attributes: Record<string, AttributeValue>) =>
  Object.entries(attributes).map(([key, value]) => ({ key, value: encodeValue(value) }));

export function encodeLogs(resource: Record<string, string>, records: EventRecord[]): string {
  const logRecords = records.map(({ name, time, severity, attributes }) => ({
    timeUnixNano: `${time}000000`,
    observedTimeUnixNano: `${time}000000`,
    severityNumber: SEVERITY_NUMBERS[severity],
    severityText: severity.toUpperCase(),
    eventName: name,
    body: { stringValue: name },
    attributes: encodeAttributes(attributes),
  }));
  return JSON.stringify({
    resourceLogs: [
      {
        resource: { attributes: encodeAttributes(resource) },
        scopeLogs: [{ scope: { name: 'allowealth.events' }, logRecords }],
      },
    ],
  });
}
