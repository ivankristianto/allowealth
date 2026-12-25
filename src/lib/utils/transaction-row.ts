import type {
  TransferFormData,
  TransactionFormData,
  TransactionOutput,
} from '@/lib/types/transaction';
import {
  exchangeRateLines,
  formatExchangeAmounts,
  formatExchangePair,
  isExchange,
  receivedAmount,
  receivedCurrency,
} from '@/lib/finance/exchange';
import { formatCurrency, showsAsZero } from '@/lib/formatting/currency-core';
import { categoryColorVar, UNCATEGORIZED_BG } from '@/lib/category-colors';
import { dateKeyOf } from './transaction-grouping';

/** U+2212, so the sign lines up with the plus and reads as minus to screen readers. */
export const MINUS_SIGN = '−';

/** What the delete confirmation shows; the same fields the full transaction JSON carried. */
export interface DeleteDetails {
  description: string;
  amount: string;
  currency: string;
  transaction_date: string;
  transfer?: { from: string; to: string; amount: string };
}

/** Everything the phone row sheet shows, read from the row's `data-row-sheet` attribute. */
export interface RowSheetData {
  id: string;
  title: string;
  signedAmount: string;
  /** Money in: income, or in a ledger a transfer into the account; colours the amount green */
  isIncome: boolean;
  date: string;
  category: string;
  account: string;
  addedBy: string;
  isRecurring: boolean;
  hasHistory: boolean;
  /** Edit, Duplicate and Delete show only where the list allows changes. */
  canChange: boolean;
  convertToRecurringHref: string;
  editPayload: TransactionFormData | TransferFormData | null;
  deleteDetails: DeleteDetails;
  transferFrom: string;
  transferTo: string;
  amountSent: string;
  amountReceived: string;
  exchangeRate: string;
}

export interface TransactionRowView {
  id: string;
  type: TransactionOutput['type'];
  title: string;
  amount: number;
  currency: TransactionOutput['currency'];
  /** Row amount without symbol or zero fraction: "−185.268", "+5.000.000", "−12.50" */
  signedAmount: string;
  fullAmount: string;
  isIncome: boolean;
  /** Money into the account the list is about; for a plain list, the same as isIncome */
  isInflow: boolean;
  /** What the row is, for its accessible names: "expense", "income", "transfer in", "transfer out" */
  kindLabel: string;
  /** Built for one account's ledger, where the account is the page and rows don't repeat it */
  inLedger: boolean;
  isDeleted: boolean;
  isRecurring: boolean;
  hasHistory: boolean;
  categoryLabel: string;
  categoryIcon: string;
  /** Stored colour key (or the uncategorized placeholder) for CategoryIcon and tint pills */
  categoryColor: string;
  /** CSS colours for the row's icon and its circle */
  iconColor: string;
  iconFill: string;
  accountName: string;
  toAccountName: string;
  createdByName: string;
  createdByInitial: string;
  /** Line two of the phone row: "Groceries · BCA - 2332" */
  meta: string;
  /** "Today", "Yesterday", "Dec 4", "Dec 4, 2025" */
  shortDate: string;
  /** "Fri, 4 Dec 2026" */
  longDate: string;
  dateKey: string;
  ariaLabel: string;
  editPayload: TransactionFormData | TransferFormData | null;
  deleteDetails: DeleteDetails;
  convertToRecurringHref: string;
  amountSent: string;
  amountReceived: string;
  exchangeRate: string;
}

/** A list row amount: sign, grouping and any non-zero fraction, no currency symbol. */
export function formatRowAmount(amount: number, currency: string, isIncome: boolean): string {
  const digits = formatCurrency(Math.abs(amount), currency, {
    trimZeroFraction: true,
    symbol: false,
  });
  if (showsAsZero(digits)) return digits;
  return `${isIncome ? '+' : MINUS_SIGN}${digits}`;
}

/** A signed net such as a ledger day total: "+986.917", "−1.514.922", or "0". */
export function formatNetAmount(total: number, currency: string): string {
  return formatRowAmount(total, currency, total > 0);
}

/** Characters in a list's longest row amount, so its amount column can be sized to fit. */
export function longestRowAmountChars(transactions: TransactionOutput[]): number {
  return transactions.reduce(
    (longest, transaction) =>
      Math.max(
        longest,
        formatRowAmount(
          parseFloat(transaction.amount) || 0,
          transaction.currency,
          transaction.type === 'income'
        ).length,
        isExchange(transaction)
          ? formatRowAmount(
              parseFloat(receivedAmount(transaction)) || 0,
              receivedCurrency(transaction),
              true
            ).length
          : 0
      ),
    0
  );
}

function localDate(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function shortDateLabel(dateKey: string, todayIso: string): string {
  const date = localDate(dateKey);
  const diffDays = Math.round((localDate(todayIso).getTime() - date.getTime()) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const sameYear = date.getFullYear() === Number(todayIso.slice(0, 4));
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function convertToRecurringHref(
  transaction: TransactionOutput,
  title: string,
  dateKey: string
): string {
  if (
    transaction.deleted_at ||
    transaction.is_recurring ||
    transaction.type === 'transfer' ||
    !transaction.category?.id ||
    !transaction.account?.id
  ) {
    return '';
  }
  const params = new URLSearchParams();
  params.set('convert', '1');
  params.set('tx_name', title || (transaction.type === 'income' ? 'Income' : 'Expense'));
  params.set('tx_type', transaction.type);
  params.set('tx_amount', transaction.amount);
  params.set('tx_currency', transaction.currency);
  params.set('tx_category_id', transaction.category.id);
  params.set('tx_account_id', transaction.account.id);
  params.set('tx_day', String(Number(dateKey.slice(8, 10))));
  params.set('tx_start_month', dateKey.slice(0, 7));
  const description = transaction.description?.trim();
  if (description) params.set('tx_description', description);
  return `/recurring?${params.toString()}`;
}

/** A category tints its circle; an uncategorized row sits on the strong surface, as elsewhere. */
function rowIconColors(categoryColor: string): { iconColor: string; iconFill: string } {
  if (categoryColor === UNCATEGORIZED_BG) {
    return { iconColor: 'var(--color-ink-muted)', iconFill: 'var(--color-surface-strong)' };
  }
  const iconColor = categoryColorVar(categoryColor);
  return {
    iconColor,
    iconFill: `color-mix(in srgb, ${iconColor} 14%, var(--color-surface))`,
  };
}

/** A transfer seen from one account: money in when it lands there from another account. */
function isTransferIn(transaction: TransactionOutput, ledgerAccountId: string): boolean {
  return (
    transaction.type === 'transfer' &&
    transaction.toAccount?.id === ledgerAccountId &&
    transaction.account.id !== ledgerAccountId
  );
}

/** "To Car loan" or "From BCA - 2332": a transfer's other side, from the ledger account's view. */
function transferCounterparty(transaction: TransactionOutput, transferIn: boolean): string {
  const other = transferIn ? transaction.account.name : transaction.toAccount?.name;
  if (!other) return 'Transfer';
  return `${transferIn ? 'From' : 'To'} ${other}`;
}

function transferPayload(transaction: TransactionOutput, dateKey: string): TransferFormData | null {
  if (!transaction.toAccount) return null;
  return {
    id: transaction.id,
    type: 'transfer',
    title: transaction.description ?? '',
    amount: transaction.amount,
    currency: transaction.currency,
    ...(isExchange(transaction) && {
      to_amount: receivedAmount(transaction),
      to_currency: receivedCurrency(transaction),
    }),
    account_id: transaction.account.id,
    account_name: transaction.account.name,
    to_account_id: transaction.toAccount.id,
    to_account_name: transaction.toAccount.name,
    transaction_date: dateKey,
  };
}

export function editPayloadOf(
  transaction: TransactionOutput
): TransactionFormData | TransferFormData | null {
  const dateKey = dateKeyOf(transaction.transaction_date);
  if (transaction.type === 'transfer') return transferPayload(transaction, dateKey);
  return {
    id: transaction.id,
    type: transaction.type,
    title: transaction.description ?? '',
    amount: transaction.amount,
    currency: transaction.currency,
    category_id: transaction.category?.id ?? '',
    account_id: transaction.account.id,
    transaction_date: dateKey,
  };
}

export interface TransactionRowOptions {
  /** Read the row from this account's side: transfers into it count as money in */
  ledgerAccountId?: string;
}

/** Display data for one transaction row, shared by the phone and desktop layouts. */
export function buildTransactionRow(
  transaction: TransactionOutput,
  todayIso: string,
  { ledgerAccountId }: TransactionRowOptions = {}
): TransactionRowView {
  const isIncome = transaction.type === 'income';
  const isTransfer = transaction.type === 'transfer';
  const exchange = isTransfer && isExchange(transaction);
  const inLedger = Boolean(ledgerAccountId);
  const transferIn = inLedger && isTransferIn(transaction, ledgerAccountId!);
  const rowCurrency = transferIn
    ? (receivedCurrency(transaction) as TransactionOutput['currency'])
    : transaction.currency;
  const amount = parseFloat(transferIn ? receivedAmount(transaction) : transaction.amount) || 0;
  const exchangeAmounts = exchange ? formatExchangeAmounts(transaction) : null;
  const exchangePair = exchange ? formatExchangePair(transaction) : '';
  const isInflow = isIncome || transferIn;
  const dateKey = dateKeyOf(transaction.transaction_date);
  const categoryLabel =
    inLedger && isTransfer
      ? transferCounterparty(transaction, transferIn)
      : transaction.category?.name || (isTransfer ? 'Transfer' : '');
  const title = transaction.description?.trim() || exchangePair || categoryLabel;
  const transferKind = exchange ? 'exchange' : 'transfer';
  const kindLabel = isTransfer
    ? [transferKind, inLedger && (transferIn ? 'in' : 'out')].filter(Boolean).join(' ')
    : isIncome
      ? 'income'
      : 'expense';
  const categoryColor = transaction.category?.color || UNCATEGORIZED_BG;
  const accountName = transaction.account?.name ?? '';
  const createdByName = transaction.created_by_user_name ?? '';
  const fullAmount = formatCurrency(amount, rowCurrency);

  return {
    id: transaction.id,
    type: transaction.type,
    title,
    amount,
    currency: rowCurrency,
    signedAmount: formatRowAmount(amount, rowCurrency, isInflow),
    fullAmount,
    isIncome,
    isInflow,
    kindLabel,
    inLedger,
    isDeleted: !!transaction.deleted_at,
    isRecurring: !!transaction.is_recurring,
    hasHistory: !!transaction.has_history,
    categoryLabel,
    categoryIcon: transaction.category?.icon || (isTransfer ? 'arrow-left-right' : 'credit-card'),
    categoryColor,
    ...rowIconColors(categoryColor),
    accountName,
    toAccountName: isTransfer ? (transaction.toAccount?.name ?? '') : '',
    createdByName,
    createdByInitial: createdByName.trim().charAt(0).toUpperCase(),
    // A ledger is one account's list, so its rows don't repeat that account
    meta: [title === exchangePair ? '' : exchangePair, categoryLabel, inLedger ? '' : accountName]
      .filter(Boolean)
      .join(' · '),
    shortDate: shortDateLabel(dateKey, todayIso),
    longDate: localDate(dateKey).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    dateKey,
    ariaLabel: `${kindLabel.charAt(0).toUpperCase()}${kindLabel.slice(1)}: ${title}, ${fullAmount}`,
    editPayload: editPayloadOf(transaction),
    deleteDetails: {
      description: title,
      amount: transaction.amount,
      currency: transaction.currency,
      transaction_date: dateKey,
      ...(isTransfer &&
        transaction.toAccount && {
          transfer: {
            from: accountName,
            to: transaction.toAccount.name,
            amount: exchangePair || fullAmount,
          },
        }),
    },
    convertToRecurringHref: convertToRecurringHref(transaction, title, dateKey),
    amountSent: exchangeAmounts?.sent ?? '',
    amountReceived: exchangeAmounts?.received ?? '',
    exchangeRate: exchange
      ? (exchangeRateLines(
          Number(transaction.amount),
          Number(receivedAmount(transaction)),
          transaction.currency,
          receivedCurrency(transaction)
        )?.join('\n') ?? '')
      : '',
  };
}

/** Spoken context for the signed amount and the author’s visible initials. */
export function rowButtonContext(row: TransactionRowView): string {
  return [row.kindLabel, row.currency, row.createdByName && `added by ${row.createdByName}`]
    .filter(Boolean)
    .join(', ');
}

/** `canChange` here is the one place that decides whether a row offers Edit, Duplicate and Delete. */
export function rowSheetData(row: TransactionRowView, showActions: boolean): RowSheetData {
  const isTransfer = row.type === 'transfer';
  return {
    id: row.id,
    title: row.title,
    signedAmount: row.signedAmount,
    isIncome: row.isInflow,
    date: row.longDate,
    category: isTransfer ? '' : row.categoryLabel,
    account: isTransfer ? '' : row.accountName,
    addedBy: row.createdByName,
    isRecurring: row.isRecurring,
    hasHistory: row.hasHistory,
    canChange: showActions && !row.isDeleted && row.editPayload !== null,
    convertToRecurringHref: row.convertToRecurringHref,
    editPayload: row.editPayload,
    deleteDetails: row.deleteDetails,
    transferFrom: isTransfer ? row.accountName : '',
    transferTo: row.toAccountName,
    amountSent: row.amountSent,
    amountReceived: row.amountReceived,
    exchangeRate: row.exchangeRate,
  };
}
