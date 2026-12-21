import { integer, maxValue, minValue, nullable, number, optional, pipe } from 'valibot';

const cardDayOfMonth = optional(
  nullable(
    pipe(
      number(),
      integer('Day must be a whole number'),
      minValue(1, 'Day must be between 1 and 31'),
      maxValue(31, 'Day must be between 1 and 31')
    )
  )
);

export const cardTermsEntries = {
  statementDay: cardDayOfMonth,
  dueDay: cardDayOfMonth,
};

export const CARD_TERMS_PAIR_MESSAGE = 'Set both the statement day and the due day, or neither';

export function hasCardTermsPair(data: {
  statementDay?: number | null;
  dueDay?: number | null;
}): boolean {
  return (data.statementDay == null) === (data.dueDay == null);
}
