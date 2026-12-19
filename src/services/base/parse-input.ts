import { safeParse, type BaseIssue, type BaseSchema, type InferOutput } from 'valibot';
import { AnalyticsServiceError, ServiceErrorCode } from '../service-errors';

/** Validate service input, turning the first issue into a 400 the route can pass through. */
export function parseInput<TSchema extends BaseSchema<unknown, unknown, BaseIssue<unknown>>>(
  schema: TSchema,
  input: unknown
): InferOutput<TSchema> {
  const result = safeParse(schema, input);
  if (!result.success) {
    throw new AnalyticsServiceError(ServiceErrorCode.VALIDATION_ERROR, result.issues[0].message);
  }
  return result.output;
}
