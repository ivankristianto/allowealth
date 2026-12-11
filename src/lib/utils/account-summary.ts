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
