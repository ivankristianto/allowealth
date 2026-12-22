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

export interface UncheckedException extends ExceptionRecord {
  breaks: 'outside this check';
}

export const EXCEPTIONS: (PageException | UncheckedException)[] = [];

export function exceptionsFor(previousRelease: string): (PageException | UncheckedException)[] {
  return EXCEPTIONS.filter((entry) => entry.previousRelease === previousRelease);
}
