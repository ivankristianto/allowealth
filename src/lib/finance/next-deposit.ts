import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type {
  NetWorthBreakdownResponse,
  NextDepositResponse,
  TargetMix,
} from '@/lib/contracts/fire-analytics';
import { TARGET_MIX_CLASSES, type TargetMixClass } from '@/lib/fire/target-mix';
import {
  FinanceDecimal,
  ZERO,
  moneyString,
  percentOf,
  percentString,
  reportingDecimals,
  roundMoney,
  sumDecimals,
} from './money';

const ROUNDING_SHARE_OF_DEPOSIT = 0.01;

function roundingUnit(deposit: Decimal, currency: Currency): Decimal {
  const smallest = new FinanceDecimal(10).pow(-reportingDecimals(currency));
  const magnitude = deposit.times(ROUNDING_SHARE_OF_DEPOSIT).log(10).floor();
  return Decimal.max(smallest, new FinanceDecimal(10).pow(magnitude));
}

export interface DepositSlice {
  balance: string;
  targetPct: number;
}

export function splitDeposit(
  slices: readonly DepositSlice[],
  amount: string,
  currency: Currency
): string[] {
  const deposit = roundMoney(amount, currency);
  if (deposit.isZero()) return slices.map(() => moneyString(ZERO, currency));

  const totalAfter = sumDecimals(slices.map((slice) => slice.balance)).plus(deposit);
  const needs = slices.map((slice) =>
    Decimal.max(ZERO, totalAfter.times(slice.targetPct).dividedBy(100).minus(slice.balance))
  );
  const totalNeed = sumDecimals(needs);
  const unit = roundingUnit(deposit, currency);
  const parts = needs.map((need) =>
    deposit.times(need).dividedBy(totalNeed).toNearest(unit, Decimal.ROUND_HALF_DOWN)
  );
  const largest = needs.reduce((best, need, index) => (need.gt(needs[best]!) ? index : best), 0);
  parts[largest] = parts[largest]!.plus(deposit.minus(sumDecimals(parts)));
  return parts.map((part) => moneyString(part, currency));
}

export interface NextDepositInput {
  netWorth: NetWorthBreakdownResponse;
  targetMix: TargetMix | null;
  deposit: string;
}

export function buildNextDeposit(input: NextDepositInput): NextDepositResponse {
  const { netWorth, targetMix, deposit } = input;
  const { currency } = netWorth;
  const counted = netWorth.by_asset_class.filter((entry) =>
    (TARGET_MIX_CLASSES as readonly string[]).includes(entry.asset_class)
  );
  const balanceOf = (assetClass: TargetMixClass) =>
    counted.find((entry) => entry.asset_class === assetClass)?.total ?? moneyString(ZERO, currency);
  const total = sumDecimals(TARGET_MIX_CLASSES.map(balanceOf));
  const shares =
    targetMix &&
    splitDeposit(
      TARGET_MIX_CLASSES.map((assetClass) => ({
        balance: balanceOf(assetClass),
        targetPct: targetMix[assetClass],
      })),
      deposit,
      currency
    );

  const leftOut = new Map<Currency, number>();
  for (const holding of counted.flatMap((entry) => entry.by_currency)) {
    if (holding.amount_converted !== null) continue;
    leftOut.set(holding.currency, (leftOut.get(holding.currency) ?? 0) + holding.account_count);
  }
  const staleCounted = netWorth.stale_accounts.filter(
    (account) =>
      counted.some((entry) => entry.asset_class === account.asset_class) &&
      !leftOut.has(account.currency)
  );

  return {
    as_of: netWorth.as_of,
    currency,
    target_mix: targetMix,
    deposit: moneyString(deposit, currency),
    counted_total: moneyString(total, currency),
    classes: TARGET_MIX_CLASSES.map((assetClass, index) => {
      const share = total.gt(0) ? percentOf(balanceOf(assetClass), total) : null;
      return {
        asset_class: assetClass,
        balance: balanceOf(assetClass),
        current_pct: share && percentString(share),
        target_pct: targetMix && targetMix[assetClass],
        deposit_share: shares && shares[index]!,
      };
    }),
    stale_threshold_days: netWorth.stale_threshold_days,
    stale_account_count: staleCounted.length,
    missing_fx: [...leftOut].map(([code, count]) => ({ currency: code, account_count: count })),
  };
}
