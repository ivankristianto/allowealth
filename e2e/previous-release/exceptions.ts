import type { DatabaseName, PageName } from './check-target';

interface ExceptionRecord {
  previousRelease: `v${number}.${number}.${number}`;
  reason: string;
  pullRequest: `https://github.com/ivankristianto/allowealth/pull/${number}`;
}

export interface PageException extends ExceptionRecord {
  breaks: 'page';
  page: PageName;
  database: DatabaseName;
}

export interface SchemaException extends ExceptionRecord {
  breaks: 'schema';
  change: `${'removed' | 'required'} ${string}.${string}`;
}

export interface UncheckedException extends ExceptionRecord {
  breaks: 'outside this check';
}

export type PreviousReleaseException = PageException | SchemaException | UncheckedException;

export const EXCEPTIONS: PreviousReleaseException[] = [];

export function exceptionsFor(previousRelease: string): PreviousReleaseException[] {
  return EXCEPTIONS.filter((entry) => entry.previousRelease === previousRelease);
}
