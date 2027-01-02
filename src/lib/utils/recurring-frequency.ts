export interface RecurringRhythm {
  frequency: 'weekly' | 'monthly';
  intervalCount: number;
  dayOfMonth: number;
  paymentDate: string;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });

function ordinalDay(day: number): string {
  const mod10 = day % 10;
  const mod100 = day % 100;
  if (mod10 === 1 && mod100 !== 11) return `${day}st`;
  if (mod10 === 2 && mod100 !== 12) return `${day}nd`;
  if (mod10 === 3 && mod100 !== 13) return `${day}rd`;
  return `${day}th`;
}

function dayOf({ frequency, dayOfMonth, paymentDate }: RecurringRhythm): string {
  return frequency === 'weekly'
    ? WEEKDAY.format(new Date(`${paymentDate}T00:00:00Z`))
    : ordinalDay(dayOfMonth);
}

function dayWithArticle(rhythm: RecurringRhythm): string {
  return rhythm.frequency === 'weekly' ? dayOf(rhythm) : `the ${dayOf(rhythm)}`;
}

export function intervalOf({
  frequency,
  intervalCount,
}: Pick<RecurringRhythm, 'frequency' | 'intervalCount'>): string {
  if (frequency === 'weekly') return `every ${intervalCount} weeks`;
  return intervalCount === 12 ? 'every year' : `every ${intervalCount} months`;
}

export function formatRecurringRhythm(rhythm: RecurringRhythm): string {
  if (rhythm.intervalCount === 1) return `Every ${dayOf(rhythm)}`;
  return `On ${dayWithArticle(rhythm)}, ${intervalOf(rhythm)}`;
}

export function rhythmAfterAmount(rhythm: RecurringRhythm): string {
  const everyOne = rhythm.frequency === 'weekly' ? 'every week' : 'every month';
  return `on ${dayWithArticle(rhythm)}, ${rhythm.intervalCount === 1 ? everyOne : intervalOf(rhythm)}`;
}
