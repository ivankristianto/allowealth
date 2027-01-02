import { addMonths, isMonthKey, monthOfDate } from '@/lib/finance/months';
import type { FieldErrors } from '@/lib/forms/field-errors.client';
import {
  dueDateOfNumber,
  editedPayments,
  editedSchedule,
  nextNumber,
  newPayments,
  numberRefusal,
  paymentOutlook,
  startDateFor,
  upcomingNumber,
  type PaymentHistory,
  type PaymentOutlook,
  type PaymentSchedule,
} from '@/lib/recurring/next-payment';
import { isBeyondAYear, longDate, outlookSentence } from '@/lib/recurring/payment-words';
import type { RecurringTemplate } from '@/lib/types/recurring';
import { intervalOf, rhythmAfterAmount } from '@/lib/utils/recurring-frequency';
import { getWorkspaceToday } from '@/lib/utils/workspace-time.client';

export interface SavedRecurring extends PaymentSchedule {
  status: RecurringTemplate['status'];
  is_installment: boolean;
  installment_label: string | null;
  history: PaymentHistory;
}

type Rhythm = Pick<PaymentSchedule, 'frequency' | 'interval_count'>;

const OTHER = 'other';

const rhythmKey = ({ frequency, interval_count }: Rhythm) => `${frequency}-${interval_count}`;
const valuesOf = (select: HTMLSelectElement) => Array.from(select.options, ({ value }) => value);

export function recurringScheduleFields(form: HTMLFormElement) {
  const field = <T extends HTMLElement = HTMLInputElement>(name: string) =>
    form.elements.namedItem(name) as unknown as T;
  const part = (selector: string) => form.querySelector<HTMLElement>(selector)!;
  const day = field<HTMLSelectElement>('day_of_month');
  const repeats = field<HTMLSelectElement>('repeats');
  const other = field<HTMLSelectElement>('other_rhythm');
  const interval = field('interval_count');
  const startMonth = field('start_month');
  const startDate = field('start_date_input');
  const total = field('total_occurrences');
  const number = field('next_number');
  const endDate = field('end_date');
  const more = part('[data-more]') as HTMLDetailsElement;
  const plainRhythms = valuesOf(repeats);
  const otherOption = new Option('', OTHER);

  let saved: SavedRecurring | null = null;
  let shownNumber = 1;
  let startTouched = false;
  let firstFreeMonth = '';
  let suggestedStart = '';

  const endMode = () => form.querySelector<HTMLInputElement>('[name="end_mode"]:checked')!.value;
  const savedEndMode = () =>
    saved?.total_occurrences ? 'count' : saved?.end_date ? 'date' : 'none';

  const rhythm = (): Rhythm => {
    const [frequency, count] = (other.value || repeats.value).split('-');
    return {
      frequency: frequency as Rhythm['frequency'],
      interval_count: Number(count === OTHER ? interval.value : count),
    };
  };
  const isWeekly = () => rhythm().frequency === 'weekly';

  const setRhythm = (next: Rhythm): void => {
    const key = rhythmKey(next);
    const isPlain = plainRhythms.includes(key);
    interval.value = String(next.interval_count);
    other.value = isPlain ? '' : key;
    if (!isPlain && other.value !== key) other.value = `${next.frequency}-${OTHER}`;
    if (isPlain) repeats.value = key;
  };

  const firstDate = () =>
    isWeekly() ? startDate.value : isMonthKey(startMonth.value) ? `${startMonth.value}-01` : '';

  const hasCounts = () =>
    total.validity.valid && number.validity.valid && Number(number.value) <= Number(total.value);

  const isComplete = () =>
    (!other.value.endsWith(OTHER) || interval.validity.valid) &&
    (isWeekly() || day.value !== '') &&
    (!(startTouched || !saved) || firstDate() !== '') &&
    (endMode() !== 'count' || hasCounts()) &&
    (endMode() !== 'date' || endDate.value !== '');

  const ends = () => {
    const mode = endMode();
    const bothEnds = mode === 'count' && saved?.total_occurrences ? saved.end_date : null;
    return {
      total_occurrences: mode === 'count' ? Number(total.value) : null,
      end_date: mode === 'date' ? endDate.value : bothEnds,
    };
  };

  const movedNumbers = () => (endMode() === 'count' ? Number(number.value) - shownNumber : 0);

  const plan = () =>
    saved && {
      schedule: saved,
      history: saved.history,
      today: getWorkspaceToday(),
      isPaused: saved.status === 'paused',
    };

  const anchorNumber = () => upcomingNumber(plan()!);

  const edit = (): Partial<PaymentSchedule> => {
    const next = rhythm();
    const change: Partial<PaymentSchedule> = {
      ...next,
      ...(isWeekly() ? {} : { day_of_month: Number(day.value) }),
      ...ends(),
    };
    if (!saved) {
      return {
        ...change,
        start_date: firstDate(),
        starting_occurrence_number: endMode() === 'count' ? Number(number.value) : 1,
      };
    }
    if (movedNumbers() !== 0) {
      change.starting_occurrence_number = saved.starting_occurrence_number + movedNumbers();
    }
    if (startTouched) {
      const before = anchorNumber() - saved.starting_occurrence_number;
      change.start_date = startDateFor(firstDate(), before, next);
    }
    return change;
  };

  const schedule = (): PaymentSchedule | null => {
    if (!isComplete()) return null;
    const current = plan();
    return current
      ? editedSchedule(current, edit())
      : ({ day_of_month: 1, ...edit() } as PaymentSchedule);
  };

  const outlook = (): PaymentOutlook | null => {
    const edited = schedule();
    const current = plan();
    return (
      edited &&
      paymentOutlook(
        current ? editedPayments(current, edit()) : newPayments(edited),
        getWorkspaceToday(),
        Boolean(edited.total_occurrences || edited.end_date)
      )
    );
  };

  const isChanged = (): boolean => {
    const edited = schedule();
    return (
      !saved ||
      !edited ||
      (Object.keys(edit()) as Array<keyof PaymentSchedule>).some(
        (key) => edited[key] !== saved![key]
      )
    );
  };

  const nextDateOfNumber = (edited: PaymentSchedule): string =>
    saved ? dueDateOfNumber(edited, anchorNumber() + movedNumbers()) : edited.start_date;

  const suggestStart = (): void => {
    if (startTouched) return;
    const today = getWorkspaceToday();
    if (!saved) {
      const passed = Number(day.value) < Number(today.slice(8));
      const upcoming = addMonths(monthOfDate(today), passed ? 1 : 0);
      startMonth.value = upcoming > firstFreeMonth ? upcoming : firstFreeMonth;
      startDate.value = today;
      return;
    }
    const edited = schedule();
    if (!edited) return;
    startDate.value = nextDateOfNumber(edited);
    startMonth.value = monthOfDate(startDate.value);
  };

  const sync = (): void => {
    suggestStart();
    if (!startTouched) suggestedStart = firstDate();
    const weekly = isWeekly();
    const usesOther = other.value !== '';
    if (usesOther) {
      const { frequency, interval_count } = rhythm();
      otherOption.text =
        interval_count === 1
          ? 'every week'
          : intervalOf({ frequency, intervalCount: interval_count });
      if (!otherOption.isConnected) repeats.append(otherOption);
      repeats.value = OTHER;
    } else {
      otherOption.remove();
    }
    const hasPast =
      saved !== null && nextNumber(saved, saved.history) !== saved.starting_occurrence_number;
    part('[data-day-of-month]').hidden = weekly;
    part('[data-short-months]').hidden = weekly || Number(day.value) <= 28;
    part('[data-start-month]').hidden = weekly;
    part('[data-start-date]').hidden = !weekly;
    part('[data-interval]').hidden = !other.value.endsWith(OTHER);
    part('[data-interval-label]').textContent = weekly
      ? 'Weeks between payments'
      : 'Months between payments';
    part('[data-start-month-label]').textContent = hasPast
      ? 'Month of the next payment'
      : 'First month';
    part('[data-start-date-label]').textContent = hasPast ? 'Next payment' : 'First payment';
    for (const box of form.querySelectorAll<HTMLElement>('[data-end-input]')) {
      box.hidden = box.dataset.endInput !== endMode();
    }
  };

  form.addEventListener('input', ({ target }) => {
    if (target === startMonth || target === startDate) {
      startTouched = !saved || firstDate() !== suggestedStart;
    }
  });
  repeats.addEventListener('input', () => {
    if (repeats.value !== OTHER) other.value = '';
  });
  other.addEventListener('input', () => {
    if (other.value === '') repeats.value = plainRhythms[0]!;
  });

  const errors = (): FieldErrors => {
    const found: FieldErrors = {};
    const startName = isWeekly() ? 'start_date_input' : 'start_month';
    if (!isWeekly() && startMonth.value && !isMonthKey(startMonth.value)) {
      found.start_month = 'Enter the month as YYYY-MM, such as 2027-01.';
    }
    if (endMode() === 'count' && total.validity.valid && number.validity.valid) {
      const refusal =
        saved && movedNumbers() !== 0
          ? numberRefusal(saved, saved.history, nextNumber(saved, saved.history) + movedNumbers())
          : null;
      if (refusal) found.next_number = refusal;
      else if (Number(number.value) > Number(total.value)) {
        found.next_number = `Enter ${total.value} or less, the total.`;
      }
    }
    const edited = schedule();
    if (!edited) return found;
    if (saved && startTouched && anchorNumber() !== nextNumber(saved, saved.history)) {
      const openDate = longDate(saved.history.openWithOverdue[0]!.dueDate);
      found[startName] =
        `You can change this once the payment of ${openDate} is confirmed or skipped.`;
    } else if (saved && startTouched) {
      const today = getWorkspaceToday();
      const savedNext = dueDateOfNumber(saved, anchorNumber());
      const earliest = savedNext < today ? savedNext : today;
      const wanted = nextDateOfNumber(edited);
      if (wanted < earliest) {
        found[startName] =
          `${longDate(wanted)} has passed. Choose a later ${isWeekly() ? 'date' : 'month'}.`;
      }
    }
    if (!saved && endMode() === 'date') {
      const first = dueDateOfNumber(edited, 1);
      if (endDate.value < first) {
        found.end_date = `Choose ${longDate(first)} or later, the first payment.`;
      }
    }
    return found;
  };

  return {
    sync,
    outlook,

    start(template: SavedRecurring | null, recorded?: { day: number; month: string }): void {
      saved = template;
      startTouched = false;
      firstFreeMonth = recorded ? addMonths(recorded.month, 1) : '';
      setRhythm(template ?? { frequency: 'monthly', interval_count: 1 });
      day.value = String(
        template?.day_of_month || recorded?.day || Number(getWorkspaceToday().slice(8))
      );
      const mode = savedEndMode();
      form.querySelector<HTMLInputElement>(`[name="end_mode"][value="${mode}"]`)!.checked = true;
      const upcoming = template ? nextNumber(template, template.history) : 1;
      shownNumber = Math.min(upcoming, template?.total_occurrences ?? upcoming);
      number.value = String(shownNumber);
      total.value = template?.total_occurrences ? String(template.total_occurrences) : '';
      endDate.value = (mode === 'date' && template?.end_date) || '';
      more.open = other.value !== '' || field('description').value !== '';
    },

    payload(): Record<string, unknown> {
      const counts = endMode() === 'count';
      const countTouched =
        savedEndMode() !== 'count' ||
        Number(total.value) !== saved?.total_occurrences ||
        movedNumbers() !== 0;
      const change = Object.fromEntries(
        Object.entries(edit()).filter(([, value]) => saved !== null || value !== null)
      );
      return {
        ...change,
        is_installment: counts && (countTouched || saved!.is_installment),
        ...(saved && !counts ? { installment_label: null } : {}),
      };
    },

    rhythmText(): string | null {
      const edited = schedule();
      return (
        edited &&
        rhythmAfterAmount({
          frequency: edited.frequency,
          intervalCount: edited.interval_count,
          dayOfMonth: edited.day_of_month,
          paymentDate: edited.start_date,
        })
      );
    },

    paymentsText(): string {
      const { start_month, start_date_input } = errors();
      if (start_month || start_date_input) return start_month ?? start_date_input!;
      const edited = schedule();
      return edited
        ? outlookSentence(saved?.status ?? 'active', edited, outlook()!)
        : endMode() === 'count' && !hasCounts()
          ? 'Fill in how many payments.'
          : 'Complete the form to see the payments.';
    },

    needsConfirmation(): boolean {
      const runs = !saved || saved.status === 'active' || saved.status === 'paused';
      return runs && isChanged() && isBeyondAYear(outlook()?.next ?? null, getWorkspaceToday());
    },

    openRefusedPart(): void {
      const refused = Array.from(more.querySelectorAll<HTMLInputElement>('input, textarea')).some(
        (input) => !input.closest('[hidden]') && !input.validity.valid
      );
      if (refused || errors().start_month || errors().start_date_input) more.open = true;
    },

    errors,
  };
}
