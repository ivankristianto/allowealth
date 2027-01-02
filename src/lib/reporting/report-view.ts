import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { formatMonthYear, getDatePartsInTimeZone } from '@/lib/utils/date';

export function getReportPeriods(timeZone: string) {
  const { year, month } = getDatePartsInTimeZone(timeZone);
  const monthlyPeriods = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(year, month - 1 - index, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return { key, label: formatMonthYear(date) };
  });
  const yearlyPeriods = Array.from({ length: 4 }, (_, index) => {
    const key = String(year - index);
    return { key, label: key };
  });
  return { monthlyPeriods, yearlyPeriods, currentMonth: month };
}

export function isAvailableReportPeriod(
  period: string,
  range: 'monthly' | 'yearly',
  { monthlyPeriods, yearlyPeriods }: ReturnType<typeof getReportPeriods>
): boolean {
  return (range === 'yearly' ? yearlyPeriods : monthlyPeriods).some(({ key }) => key === period);
}

export function resolveReportView(
  url: URL,
  timeZone: string,
  currencies: Currency[],
  currencyCookie?: string
) {
  const { monthlyPeriods, yearlyPeriods, currentMonth } = getReportPeriods(timeZone);
  const range = url.searchParams.get('range') === 'yearly' ? 'yearly' : 'monthly';
  const periods = range === 'yearly' ? yearlyPeriods : monthlyPeriods;
  const requestedPeriod = url.searchParams.get('period');
  const selected = periods.find(({ key }) => key === requestedPeriod);
  const periodUnavailable = requestedPeriod !== null && !selected;
  const period = selected ?? periods[0];
  const requestedCurrency = [url.searchParams.get('currency'), currencyCookie].find(
    (value): value is Currency => !!value && isValidCurrency(value) && currencies.includes(value)
  );
  return {
    range,
    period: period.key,
    label: period.label,
    currency: requestedCurrency ?? currencies[0],
    monthlyPeriods,
    yearlyPeriods,
    currentMonth,
    periodUnavailable,
  } as const;
}
