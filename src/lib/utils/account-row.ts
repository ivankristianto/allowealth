import { formatCurrency } from '@/lib/formatting/currency-core';
import { ACCOUNT_TYPE_LABELS, type AccountOutput } from '@/lib/types/account';
import type { Currency } from '@/lib/constants/currency';
import { MINUS_SIGN } from './transaction-row';

/** Display data for one account row, shared by the phone and desktop layouts. */
export interface AccountRowView {
  id: string;
  name: string;
  typeLabel: string;
  ownerName: string;
  ownerInitial: string;
  currency: Currency;
  /** Stored balance, unsigned for debts; what the update and edit dialogs expect */
  balance: number;
  /** "Rp18.450.000", "−Rp431.700.000" for a debt, "$4,500.50" */
  balanceLabel: string;
  isDebt: boolean;
  /** "10 Dec", or "28 Nov 2025" outside the current year */
  updatedLabel: string;
  /** Line two of the phone row: "Bank account · Dad · 10 Dec" */
  meta: string;
  ariaLabel: string;
}

/** A balance as the list shows it: no zero fraction, and debts carry a true minus sign. */
export function formatAccountBalance(balance: number, currency: string, isDebt: boolean): string {
  const digits = formatCurrency(Math.abs(balance), currency, { trimZeroFraction: true });
  return isDebt && balance !== 0 ? `${MINUS_SIGN}${digits}` : digits;
}

/** Day first, like the Transactions day headers; the year only when it isn't this year. */
export function formatUpdatedDate(date: Date, todayIso: string): string {
  const sameYear = date.getFullYear() === Number(todayIso.slice(0, 4));
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function buildAccountRow(
  account: Pick<
    AccountOutput,
    'id' | 'name' | 'type' | 'account_class' | 'balance' | 'currency' | 'last_updated'
  >,
  ownerName: string | undefined,
  todayIso: string
): AccountRowView {
  const balance = Number.parseFloat(account.balance || '0') || 0;
  const isDebt = account.account_class === 'debt';
  const typeLabel = ACCOUNT_TYPE_LABELS[account.type] || account.type;
  const owner = ownerName?.trim() ?? '';
  const balanceLabel = formatAccountBalance(balance, account.currency, isDebt);
  const updatedLabel = formatUpdatedDate(new Date(account.last_updated), todayIso);

  return {
    id: account.id,
    name: account.name,
    typeLabel,
    ownerName: owner,
    ownerInitial: owner.charAt(0).toUpperCase(),
    currency: account.currency,
    balance,
    balanceLabel,
    isDebt,
    updatedLabel,
    meta: [typeLabel, owner, updatedLabel].filter(Boolean).join(' · '),
    ariaLabel: [
      account.name,
      `${isDebt ? 'owed' : 'balance'} ${balanceLabel}`,
      typeLabel,
      owner && `owned by ${owner}`,
      `updated ${updatedLabel}`,
    ]
      .filter(Boolean)
      .join(', '),
  };
}
