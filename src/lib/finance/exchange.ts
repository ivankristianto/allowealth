import { CURRENCY_META, DEFAULT_CURRENCY, isValidCurrency } from '@/lib/constants/currency';
import { formatCurrency } from '@/lib/formatting/currency-core';

export interface ExchangeAmounts {
  amount: string;
  currency: string;
  to_amount?: string | null;
  to_currency?: string | null;
}

export function isExchange(row: { to_amount?: string | null }): boolean {
  return row.to_amount !== null && row.to_amount !== undefined && row.to_amount !== '';
}

export function receivedAmount(row: { amount: string; to_amount?: string | null }): string {
  return isExchange(row) ? row.to_amount! : row.amount;
}

export function receivedCurrency(row: { currency: string; to_currency?: string | null }): string {
  return row.to_currency || row.currency;
}

function localeOf(currency: string): string {
  return CURRENCY_META[isValidCurrency(currency) ? currency : DEFAULT_CURRENCY].locale;
}

function formatRate(rate: number, currency: string): string {
  const digits: Intl.NumberFormatOptions =
    rate >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 };
  return new Intl.NumberFormat(localeOf(currency), digits).format(rate);
}

export function exchangeRateLines(
  sent: number,
  received: number,
  fromCurrency: string,
  toCurrency: string
): [string, string] | null {
  if (!(sent > 0) || !(received > 0) || !Number.isFinite(sent) || !Number.isFinite(received)) {
    return null;
  }
  return [
    `1 ${fromCurrency} = ${formatRate(received / sent, toCurrency)} ${toCurrency}`,
    `1 ${toCurrency} = ${formatRate(sent / received, fromCurrency)} ${fromCurrency}`,
  ];
}

export function formatExchangeAmounts(row: ExchangeAmounts): { sent: string; received: string } {
  const sent = `${row.currency} ${formatCurrency(Number(row.amount), row.currency, {
    symbol: false,
    trimZeroFraction: true,
  })}`;
  const toCurrency = receivedCurrency(row);
  const received = formatCurrency(Number(receivedAmount(row)), toCurrency, {
    trimZeroFraction: true,
  });
  return { sent, received };
}

export function formatExchangePair(row: ExchangeAmounts): string {
  const { sent, received } = formatExchangeAmounts(row);
  return `${sent} → ${received}`;
}
