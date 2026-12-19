type Json = Record<string, unknown>;

export interface OpenApiSchema {
  $ref?: string;
  allOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  type?: string | string[];
  enum?: unknown[];
  pattern?: string;
  properties?: Record<string, OpenApiSchema>;
  required?: string[];
  items?: OpenApiSchema;
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function typeMatches(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  return actual === type || (type === 'number' && actual === 'integer');
}

/**
 * Every mismatch between a JSON value and a schema of a bundled OpenAPI 3.1 document, as
 * `path: problem`. A property the schema does not list is a mismatch too, except directly
 * under an `allOf`, whose parts each list only their own properties.
 */
export function schemaViolations(
  document: Json,
  value: unknown,
  schema: OpenApiSchema,
  path = '$',
  strictKeys = true
): string[] {
  if (schema.$ref) {
    const target = schema.$ref
      .replace(/^#\//, '')
      .split('/')
      .reduce<unknown>((node, key) => (node as Json | undefined)?.[key], document);
    if (!target) return [`${path}: unresolved ${schema.$ref}`];
    return schemaViolations(document, value, target as OpenApiSchema, path, strictKeys);
  }
  if (schema.allOf) {
    return schema.allOf.flatMap((part) => schemaViolations(document, value, part, path, false));
  }
  if (schema.oneOf) {
    const attempts = schema.oneOf.map((option) =>
      schemaViolations(document, value, option, path, strictKeys)
    );
    return attempts.some((attempt) => attempt.length === 0)
      ? []
      : [`${path}: matches no oneOf option (${attempts.map((a) => a[0]).join(' | ')})`];
  }

  const types = schema.type === undefined ? [] : [schema.type].flat();
  if (types.length > 0 && !types.some((type) => typeMatches(value, type))) {
    return [`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`];
  }
  if (value === null) return [];
  if (schema.enum && !schema.enum.includes(value)) return [`${path}: not in enum`];
  if (schema.pattern && typeof value === 'string' && !new RegExp(schema.pattern).test(value)) {
    return [`${path}: does not match ${schema.pattern}`];
  }
  if (Array.isArray(value)) {
    const items = schema.items;
    return items
      ? value.flatMap((item, i) => schemaViolations(document, item, items, `${path}[${i}]`))
      : [];
  }
  if (typeof value === 'object') {
    const record = value as Json;
    const properties = schema.properties ?? {};
    return [
      ...(schema.required ?? [])
        .filter((key) => !(key in record))
        .map((key) => `${path}.${key}: required but missing`),
      ...Object.keys(record)
        .filter((key) => strictKeys && schema.properties && !(key in properties))
        .map((key) => `${path}.${key}: not in the schema`),
      ...Object.entries(properties)
        .filter(([key]) => key in record)
        .flatMap(([key, child]) =>
          schemaViolations(document, record[key], child, `${path}.${key}`)
        ),
    ];
  }
  return [];
}
