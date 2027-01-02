import type { ActivityCursor } from './filters';

export interface ActivityItem {
  id: string;
  time: string;
  summary: string;
  detail: string | null;
}

export interface ActivityLine {
  day: string;
  sentence: string;
  isBlocked: boolean;
  icon: ActivityIcon;
  count: number;
  firstTime: string;
  lastTime: string;
  items: ActivityItem[];
  rest: { before: ActivityCursor; through: ActivityCursor } | null;
}

export type ActivityIcon = 'blocked' | 'money' | 'sign-in' | 'access' | 'other';

export interface ActivityPage {
  lines: ActivityLine[];
  older: ActivityCursor | null;
}

export interface FoldableEvent {
  cursor: ActivityCursor;
  day: string;
  kind: string;
  actor: string;
}

export interface Fold<T extends FoldableEvent> {
  first: T;
  last: T;
  count: number;
  shown: T[];
}

export async function foldEvents<T extends FoldableEvent>(
  events: AsyncIterable<T>,
  { maxFolds, maxShown }: { maxFolds: number; maxShown: number }
): Promise<{ folds: Fold<T>[]; hasMore: boolean }> {
  const folds: Fold<T>[] = [];
  for await (const event of events) {
    const current = folds.at(-1);
    if (
      current &&
      current.first.day === event.day &&
      current.first.kind === event.kind &&
      current.first.actor === event.actor
    ) {
      current.last = event;
      current.count += 1;
      if (current.shown.length < maxShown) current.shown.push(event);
      continue;
    }
    if (folds.length === maxFolds) return { folds, hasMore: true };
    folds.push({ first: event, last: event, count: 1, shown: [event] });
  }
  return { folds, hasMore: false };
}
