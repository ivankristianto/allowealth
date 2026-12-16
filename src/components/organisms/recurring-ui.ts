import type { RecurringOccurrence } from '@/lib/types/recurring';

export type RecurringOccurrenceType = 'expense' | 'income';
export type RecurringActionType = 'confirm' | 'skip';
export type EndMode = 'none' | 'count' | 'date';

interface InstallmentStateInput {
  selectedEndMode: EndMode;
  totalOccurrencesValue: string;
  isInstallmentChecked: boolean;
  startingOccurrenceNumber: string;
  installmentLabel: string;
}

interface InstallmentStateOutput {
  enabled: boolean;
  checked: boolean;
  showFields: boolean;
  startingOccurrenceNumber: string;
  installmentLabel: string;
}

function getTimingNoun(type: RecurringOccurrenceType): string {
  return type === 'income' ? 'expected date' : 'due date';
}

function getTimingVerb(type: RecurringOccurrenceType): string {
  return type === 'income' ? 'Expected' : 'Due';
}

export function getOccurrenceDateLabel(type: RecurringOccurrenceType, dateLabel: string): string {
  return `${getTimingVerb(type)} on ${dateLabel}`;
}

export function getPendingOccurrenceTiming(
  occurrence: Pick<RecurringOccurrence, 'status' | 'due_date'>,
  todayIso: string
): 'Overdue' | 'Due today' | 'Scheduled' {
  if (occurrence.status === 'pending') {
    if (occurrence.due_date < todayIso) return 'Overdue';
    if (occurrence.due_date === todayIso) return 'Due today';
  }
  return 'Scheduled';
}

export function getOccurrenceActionWarning(
  action: RecurringActionType,
  type: RecurringOccurrenceType
): string {
  return `You can only ${action} occurrences on or after the ${getTimingNoun(type)}`;
}

export function normalizeInstallmentState(input: InstallmentStateInput): InstallmentStateOutput {
  const countValue = Number.parseInt(input.totalOccurrencesValue || '0', 10);
  const enabled = input.selectedEndMode === 'count' && countValue > 0;

  if (!enabled) {
    return {
      enabled: false,
      checked: false,
      showFields: false,
      startingOccurrenceNumber: '1',
      installmentLabel: 'Installment',
    };
  }

  return {
    enabled: true,
    checked: input.isInstallmentChecked,
    showFields: input.isInstallmentChecked,
    startingOccurrenceNumber: input.startingOccurrenceNumber || '1',
    installmentLabel: input.installmentLabel || 'Installment',
  };
}
