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

export type PerformanceXirr = XirrResult | { status: 'opening_balance_only'; rate: null };

export interface InvestmentPerformance {
  net_invested: Decimal;
  current_value: Decimal;
  unrealized_gain: Decimal | null;
  unrealized_gain_pct: Decimal | null;
  xirr: PerformanceXirr;
}

/**
 * Cost basis, unrealized gain and XIRR of one holding worth `currentValue` on `asOfDate`.
 * Without `flowsRecorded` the basis is an opening balance alone, so gain and XIRR stay null.
 */
export function computePerformance(
  flows: readonly InvestmentFlow[],
  currentValue: DecimalInput,
  asOfDate: string,
  { flowsRecorded = true }: { flowsRecorded?: boolean } = {}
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

  if (!flowsRecorded) {
    return {
      net_invested: netInvested,
      current_value: value,
      unrealized_gain: null,
      unrealized_gain_pct: null,
      xirr: netInvested.isZero()
        ? { status: 'no_cashflows', rate: null }
        : { status: 'opening_balance_only', rate: null },
    };
  }

  const gain = value.minus(netInvested);
  return {
    net_invested: netInvested,
    current_value: value,
    unrealized_gain: gain,
    unrealized_gain_pct: netInvested.greaterThan(0) ? percentOf(gain, netInvested) : null,
    xirr: xirr(dated),
  };
}
