import type { Currency } from '@/lib/constants/currency';
import type { ScheduleCellBasis, ScheduleYearResponse } from '@/lib/contracts/schedule';
import { ZERO, moneyString, toDecimal } from '@/lib/finance/money';

export const TOP_PAYMENT_COUNT = 3;

export interface MonthPayment {
  account_id: string;
  name: string;
  currency: Currency;
  amount: string;
  converted: string | null;
  basis: ScheduleCellBasis;
}

export interface MonthSummary {
  month: string;
  total: string;
  received: string;
  pending: string;
  payments: number;
  received_payments: number;
  missed: number;
  held_without_payment: number;
  top: MonthPayment[];
}

export function monthSummaries(data: ScheduleYearResponse): MonthSummary[] {
  const primary = data.currency;
  return data.months.map((entry, index) => {
    let received = ZERO;
    let pending = ZERO;
    let receivedPayments = 0;
    let missed = 0;
    let heldWithoutPayment = 0;
    const paying: MonthPayment[] = [];
    for (const holding of data.holdings) {
      const cell = holding.cells[index]!;
      if (cell.basis === 'missed') missed += 1;
      if (cell.amount === null || toDecimal(cell.amount).isZero()) {
        if (cell.held && cell.basis !== 'missed') heldWithoutPayment += 1;
        continue;
      }
      paying.push({
        account_id: holding.account_id,
        name: holding.name,
        currency: holding.currency,
        amount: cell.amount,
        converted: cell.converted,
        basis: cell.basis,
      });
      if (cell.basis === 'received') receivedPayments += 1;
      if (cell.converted === null) continue;
      if (cell.basis === 'received') received = received.plus(cell.converted);
      else pending = pending.plus(cell.converted);
    }
    const byConverted = (payment: MonthPayment) =>
      payment.converted === null ? ZERO.minus(1) : toDecimal(payment.converted);
    const top = [...paying]
      .sort((a, b) => byConverted(b).comparedTo(byConverted(a)))
      .slice(0, TOP_PAYMENT_COUNT);
    return {
      month: entry.month,
      total: data.totals.months[index]!,
      received: moneyString(received, primary),
      pending: moneyString(pending, primary),
      payments: paying.length,
      received_payments: receivedPayments,
      missed,
      held_without_payment: heldWithoutPayment,
      top,
    };
  });
}
