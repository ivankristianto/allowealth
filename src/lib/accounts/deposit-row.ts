import type { DepositTerm } from '@/lib/contracts/time-deposit';
import { formatUpdatedDate } from '@/lib/utils/account-row';
import { addMonths, lastDayOfMonth, monthOfDate } from '@/lib/finance/months';

export interface DepositRowLabels {
  meta: string;
  terms: string;
  countdown: string;
  matured: boolean;
}

export interface DepositDialogData {
  id: string;
  name: string;
  currency: string;
  balance: number;
  maturityDate: string;
  ratePct: string;
  termMonths: number;
  interest: string | null;
  interestOpen: boolean;
  payoutAccountId: string;
}

function localDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00`);
}

function rate(term: DepositTerm): string {
  return `${Number(term.rate_pct)}%`;
}

export function termMonths(term: Pick<DepositTerm, 'purchase_date' | 'maturity_date'>): number {
  const [startYear, startMonth] = term.purchase_date.split('-').map(Number) as [number, number];
  const [endYear, endMonth] = term.maturity_date.split('-').map(Number) as [number, number];
  return Math.max(1, (endYear - startYear) * 12 + (endMonth - startMonth));
}

export function depositRowLabels(term: DepositTerm, todayIso: string): DepositRowLabels {
  const maturity = formatUpdatedDate(localDate(term.maturity_date), todayIso);
  const days = term.days_left === 1 ? '1 day' : `${term.days_left} days`;
  return {
    meta: term.matured ? `Matured ${maturity} · ${rate(term)}` : `${days} left · ${rate(term)}`,
    terms: `${rate(term)} · ${maturity}`,
    countdown: term.matured ? 'Matured' : days,
    matured: term.matured,
  };
}

export function depositDialogData(
  account: { id: string; name: string; currency: string; balance: number },
  term: DepositTerm
): DepositDialogData {
  return {
    id: account.id,
    name: account.name,
    currency: account.currency,
    balance: account.balance,
    maturityDate: term.maturity_date,
    ratePct: term.rate_pct,
    termMonths: termMonths(term),
    interest: term.maturity_interest,
    interestOpen: term.interest_open,
    payoutAccountId: term.payout_account_id ?? '',
  };
}

export function maturityAfter(startIso: string, months: number): string {
  const month = addMonths(monthOfDate(startIso), months);
  const wanted = `${month}-${startIso.slice(8, 10)}`;
  const lastDay = lastDayOfMonth(month);
  return wanted > lastDay ? lastDay : wanted;
}

export function defaultInterestCategory(categories: Array<{ id: string; name: string }>): string {
  return (
    categories.find((category) => /interest|bunga|deposit/i.test(category.name))?.id ??
    categories[0]?.id ??
    ''
  );
}
