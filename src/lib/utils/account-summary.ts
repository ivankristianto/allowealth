import { receivedAmount } from '@/lib/finance/exchange';
import type { Currency } from '@/lib/constants/currency';
import type { SummaryStripItem } from '@/components/molecules/summary-strip';

type CurrencyTotals = Array<{ currency: Currency; amount: number }>;

/** Net worth, assets and debt for the accounts strip, in ink: a debt is a fact, not an alarm. */
export function accountSummaryItems(
  accountTotals: CurrencyTotals,
  debtTotals: CurrencyTotals
): SummaryStripItem[] {
  const currencies = [...new Set([...accountTotals, ...debtTotals].map((row) => row.currency))];
  const amountIn = (rows: CurrencyTotals, currency: Currency) =>
    rows.find((row) => row.currency === currency)?.amount ?? 0;
  const assets = currencies
    .map((currency) => ({ currency, amount: amountIn(accountTotals, currency) }))
    .filter((row) => row.amount > 0);
  const debt = currencies
    .map((currency) => ({ currency, amount: -Math.abs(amountIn(debtTotals, currency)) }))
    .filter((row) => row.amount < 0);
  const netWorth = currencies.map((currency) => ({
    currency,
    amount: amountIn(accountTotals, currency) - Math.abs(amountIn(debtTotals, currency)),
  }));

  return [
    {
      key: 'net-worth',
      label: 'Net worth',
      amounts: netWorth,
      info: 'What the accounts hold minus what is owed.',
    },
    { key: 'assets', label: 'Assets', amounts: assets },
    ...(debt.length > 0 ? [{ key: 'debt', label: 'Debt', amounts: debt }] : []),
  ];
}

/**
 * The balance the month's transactions lead to from last month's close. A debt runs the other
 * way: spending on a card raises what is owed and a payment into it lowers it. Investments move
 * with prices, not transactions, so they have no expected balance.
 */
export function expectedBalance(
  start: number | null,
  net: number,
  accountClass: 'liquid' | 'debt' | 'non_liquid'
): number | null {
  if (start === null || accountClass === 'non_liquid') return null;
  const cents =
    Math.round(start * 100) + (accountClass === 'debt' ? -1 : 1) * Math.round(net * 100);
  return cents / 100;
}

/** How far the recorded balance is from what the month's transactions add up to; 0 when they agree or nothing to compare. */
export function balanceGap(recorded: number, calculated: number | null): number {
  if (calculated === null) return 0;
  const cents = Math.round(recorded * 100) - Math.round(calculated * 100);
  return cents / 100;
}

/** The account page strip: the balance, then the month's money in and out. */
export function accountDetailItems(
  balance: number,
  moneyIn: number,
  moneyOut: number,
  currency: Currency,
  isDebt: boolean,
  inCredit = false
): SummaryStripItem[] {
  return [
    {
      key: 'balance',
      label: inCredit ? 'In credit' : isDebt ? 'Owed' : 'Balance',
      amounts: [{ currency, amount: isDebt ? Math.abs(balance) : balance }],
    },
    { key: 'in', label: 'Money in', shortLabel: 'In', amounts: [{ currency, amount: moneyIn }] },
    {
      key: 'out',
      label: 'Money out',
      shortLabel: 'Out',
      amounts: [{ currency, amount: -Math.abs(moneyOut) }],
    },
  ];
}

/** A ledger's net from the account's side, counting only transactions dated on or before `until`. */
export function ledgerNetUntil(
  transactions: Array<{
    type: string;
    amount: string;
    to_amount?: string | null;
    transaction_date: Date | string;
    account: { id: string };
    toAccount?: { id: string } | null;
  }>,
  accountId: string,
  until: Date
): number {
  let cents = 0;
  for (const transaction of transactions) {
    if (new Date(transaction.transaction_date) > until) continue;
    const transferIn =
      transaction.type === 'transfer' &&
      transaction.toAccount?.id === accountId &&
      transaction.account.id !== accountId;
    const counted = transferIn ? receivedAmount(transaction) : transaction.amount;
    const amount = Math.round(Math.abs(Number.parseFloat(counted) || 0) * 100);
    cents += transaction.type === 'income' || transferIn ? amount : -amount;
  }
  return cents / 100;
}
