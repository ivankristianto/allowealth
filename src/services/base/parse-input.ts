import { safeParse, type BaseIssue, type BaseSchema, type InferOutput } from 'valibot';
import { AnalyticsServiceError, ServiceErrorCode } from '../service-errors';

/** Validate service input: a 400 with the first message, and every issue with its field path. */
export function parseInput<TSchema extends BaseSchema<unknown, unknown, BaseIssue<unknown>>>(
  schema: TSchema,
  input: unknown
): InferOutput<TSchema> {
  const result = safeParse(schema, input);
  if (!result.success) {
    const issues = result.issues.map((issue) => ({
      path: issue.path?.flatMap((item) => (item.key === null ? [] : [String(item.key)])) ?? [],
      message: issue.message,
      code: issue.type,
    }));
    throw new AnalyticsServiceError(
      ServiceErrorCode.VALIDATION_ERROR,
      result.issues[0].message,
      400,
      { issues }
    );
  }
  return result.output;
}
