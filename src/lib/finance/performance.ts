import type Decimal from 'decimal.js';
import { ZERO, percentOf, toDecimal, type DecimalInput } from './money';
import { xirr, type DatedCashflow, type XirrResult } from './xirr';

export interface InvestmentFlow {
  /** YYYY-MM-DD */
  date: string;
  type: 'contribution' | 'withdrawal';
  /** Always positive; the type gives the direction. */
  amount: DecimalInput;
}

export interface InvestmentPerformance {
  net_invested: Decimal;
  current_value: Decimal;
  unrealized_gain: Decimal;
  unrealized_gain_pct: Decimal | null;
  xirr: XirrResult;
}

/**
 * Cost basis, unrealized gain and XIRR of one holding. Contributions are money put in,
 * withdrawals money taken out, and `currentValue` is what is left on `asOfDate`.
 */
export function computePerformance(
  flows: readonly InvestmentFlow[],
  currentValue: DecimalInput,
  asOfDate: string
): InvestmentPerformance {
  const value = toDecimal(currentValue);
  let netInvested = ZERO;
  const dated: DatedCashflow[] = [];

  for (const flow of flows) {
    const amount = toDecimal(flow.amount);
    if (flow.type === 'contribution') {
      netInvested = netInvested.plus(amount);
      dated.push({ date: flow.date, amount: amount.negated() });
    } else {
      netInvested = netInvested.minus(amount);
      dated.push({ date: flow.date, amount });
    }
  }
  if (flows.length > 0) dated.push({ date: asOfDate, amount: value });

  const gain = value.minus(netInvested);
  return {
    net_invested: netInvested,
    current_value: value,
    unrealized_gain: gain,
    unrealized_gain_pct: netInvested.greaterThan(0) ? percentOf(gain, netInvested) : null,
    xirr: xirr(dated),
  };
}
