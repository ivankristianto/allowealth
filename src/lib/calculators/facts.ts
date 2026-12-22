import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import { subtractAmounts } from './plain-amount';
import { termText } from './wording';

export type ComparableFact = { key: string; label: string } & (
  { unit: 'money'; amount: string } | { unit: 'months'; months: number }
);

export interface ComparableFacts {
  headline: string;
  facts: readonly ComparableFact[];
}

export interface ComparedFact {
  key: string;
  label: string;
  now: string | null;
  kept: string | null;
  difference: string | null;
}

function factText(fact: ComparableFact, currency: Currency): string {
  return fact.unit === 'money'
    ? formatMoneyString(fact.amount, currency)
    : termText(fact.months) || '0 months';
}

function differenceText(now: ComparableFact, kept: ComparableFact, currency: Currency) {
  if (now.unit === 'money' && kept.unit === 'money') {
    const amount = subtractAmounts(now.amount, kept.amount);
    const text = formatMoneyString(amount, currency);
    return amount.startsWith('-') || !/[1-9]/.test(amount) ? text : `+${text}`;
  }
  if (now.unit === 'months' && kept.unit === 'months') {
    const months = now.months - kept.months;
    if (months === 0) return '0 months';
    return `${months < 0 ? '-' : '+'}${termText(Math.abs(months))}`;
  }
  return null;
}

export function compareFacts(
  now: ComparableFacts,
  kept: ComparableFacts,
  currency: Currency
): ComparedFact[] {
  const keys = new Set([...now.facts, ...kept.facts].map(({ key }) => key));
  return [...keys].map((key) => {
    const current = now.facts.find((fact) => fact.key === key);
    const other = kept.facts.find((fact) => fact.key === key);
    return {
      key,
      label: (current ?? other)!.label,
      now: current ? factText(current, currency) : null,
      kept: other ? factText(other, currency) : null,
      difference: current && other ? differenceText(current, other, currency) : null,
    };
  });
}

export function headlineDifference(
  now: ComparableFacts,
  kept: ComparableFacts,
  currency: Currency
): string | null {
  if (now.headline !== kept.headline) return null;
  return (
    compareFacts(now, kept, currency).find(({ key }) => key === now.headline)?.difference ?? null
  );
}
