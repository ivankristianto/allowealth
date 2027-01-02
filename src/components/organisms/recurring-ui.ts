export type RecurringOccurrenceType = 'expense' | 'income';
export type RecurringActionType = 'confirm' | 'skip';

function getTimingNoun(type: RecurringOccurrenceType): string {
  return type === 'income' ? 'expected date' : 'due date';
}

function getTimingVerb(type: RecurringOccurrenceType): string {
  return type === 'income' ? 'Expected' : 'Due';
}

export function getOccurrenceDateLabel(type: RecurringOccurrenceType, dateLabel: string): string {
  return `${getTimingVerb(type)} on ${dateLabel}`;
}

export function getOccurrenceActionWarning(
  action: RecurringActionType,
  type: RecurringOccurrenceType
): string {
  return `You can only ${action} occurrences on or after the ${getTimingNoun(type)}`;
}
