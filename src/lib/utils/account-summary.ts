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
  isDebt: boolean
): SummaryStripItem[] {
  return [
    {
      key: 'balance',
      label: isDebt ? 'Owed' : 'Balance',
      amounts: [{ currency, amount: isDebt ? -Math.abs(balance) : balance }],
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
