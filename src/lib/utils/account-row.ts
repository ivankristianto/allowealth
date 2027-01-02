import { formatCurrency, showsAsZero } from '@/lib/formatting/currency-core';
import { ACCOUNT_TYPE_LABELS, type AccountOutput, type AccountType } from '@/lib/types/account';
import { ICON_TYPE_BY_DEFAULT_CATEGORY_NAME } from '@/lib/constants/account-categories';
import type { Currency } from '@/lib/constants/currency';
import { getCurrentDateISO } from './date';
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
  spokenDebtLabel: string | null;
  isDebt: boolean;
  /** "10 Dec", or "28 Nov 2025" outside the current year */
  updatedLabel: string;
  /** Line two of the phone row: "Bank account · Dad · 10 Dec" */
  meta: string;
}

/** A balance as the list shows it: no zero fraction, and debts carry a true minus sign. */
export function formatAccountBalance(balance: number, currency: string, isDebt: boolean): string {
  const digits = formatCurrency(Math.abs(balance), currency, { trimZeroFraction: true });
  return isDebt && !showsAsZero(digits) ? `${MINUS_SIGN}${digits}` : digits;
}

export function cardInCredit(type: AccountType, balance: number): boolean {
  return type === 'credit_card' && balance < 0;
}

/** Day first, like the Transactions day headers; the year only when it isn't this year. */
export function formatUpdatedDate(dayIso: string, todayIso: string): string {
  const sameYear = dayIso.slice(0, 4) === todayIso.slice(0, 4);
  return new Date(`${dayIso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function accountIconType(
  type: AccountType,
  categoryName: string | null | undefined
): AccountType {
  if (type !== 'other' || !categoryName) return type;
  return ICON_TYPE_BY_DEFAULT_CATEGORY_NAME.get(categoryName) ?? type;
}

const ICON_COLOR_BY_TYPE = {
  cash: 'var(--color-success)',
  bank_account: 'var(--color-info)',
  e_wallet: 'var(--color-accent)',
  credit_card: 'var(--color-primary)',
  loan: 'var(--color-ink-muted)',
  stock: 'var(--color-series-1)',
  gold: 'var(--color-series-2)',
  bond: 'var(--color-series-3)',
  crypto: 'var(--color-series-4)',
  mutual_fund: 'var(--color-series-5)',
  insurance_cash_value: 'var(--color-accent)',
  retirement: 'var(--color-success)',
  time_deposit: 'var(--color-series-5)',
  other: null,
} as const satisfies Record<AccountType, string | null>;

export function accountIconColors(iconType: AccountType): { iconColor: string; iconFill: string } {
  const iconColor = ICON_COLOR_BY_TYPE[iconType];
  if (!iconColor) {
    return { iconColor: 'var(--color-ink-muted)', iconFill: 'var(--color-surface-strong)' };
  }
  return { iconColor, iconFill: `color-mix(in srgb, ${iconColor} 14%, var(--color-surface))` };
}

export function buildAccountRow(
  account: Pick<
    AccountOutput,
    'id' | 'name' | 'type' | 'account_class' | 'balance' | 'currency' | 'last_updated'
  >,
  ownerName: string | undefined,
  { todayIso, timeZone }: { todayIso: string; timeZone: string }
): AccountRowView {
  const balance = Number.parseFloat(account.balance || '0') || 0;
  const isDebt = account.account_class === 'debt';
  const inCredit = cardInCredit(account.type, balance);
  const typeLabel = ACCOUNT_TYPE_LABELS[account.type] || account.type;
  const owner = ownerName?.trim() ?? '';
  const balanceLabel = formatAccountBalance(balance, account.currency, isDebt && !inCredit);
  const unsignedLabel = formatCurrency(Math.abs(balance), account.currency, {
    trimZeroFraction: true,
  });
  const updatedLabel = formatUpdatedDate(
    getCurrentDateISO(timeZone, new Date(account.last_updated)),
    todayIso
  );

  return {
    id: account.id,
    name: account.name,
    typeLabel,
    ownerName: owner,
    ownerInitial: owner.charAt(0).toUpperCase(),
    currency: account.currency,
    balance,
    balanceLabel,
    spokenDebtLabel: isDebt ? `${inCredit ? 'In credit' : 'Owed'} ${unsignedLabel}` : null,
    isDebt,
    updatedLabel,
    meta: [typeLabel, owner, updatedLabel].filter(Boolean).join(' · '),
  };
}

/** Everything the account panel and sheet show, read from the row's `data-account-sheet`. */
export interface AccountSheetData {
  id: string;
  name: string;
  /** "Bank Account · Dad · IDR · updated 10 Dec" */
  meta: string;
  balanceLabel: string;
  href: string;
  /** Past months show snapshots, so the panel offers no changes */
  canChange: boolean;
  /** "Rp500.000 above its transactions", or null when nothing needs a look */
  check: string | null;
  balance: number;
  currency: Currency;
  type: string;
  categoryId: string;
  categoryLabel: string;
  ownerId: string;
  valueLabel?: string;
  price?: string;
  lineFirst?: string;
  lineLast?: string;
  lineChange?: string;
  lineText?: string;
  lineUp?: boolean;
}

export function accountSheetData(
  row: AccountRowView,
  account: { type: string; category_id?: string | null; created_by_user_id?: string },
  categoryLabel: string,
  canChange: boolean,
  check: string | null,
  href = `/accounts/${row.id}`
): AccountSheetData {
  return {
    id: row.id,
    name: row.name,
    meta: [row.typeLabel, row.ownerName, row.currency, `updated ${row.updatedLabel}`]
      .filter(Boolean)
      .join(' · '),
    balanceLabel: row.balanceLabel,
    href,
    canChange,
    check,
    balance: row.balance,
    currency: row.currency,
    type: account.type,
    categoryId: account.category_id || '',
    categoryLabel,
    ownerId: account.created_by_user_id || '',
  };
}
