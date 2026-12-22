import { project } from './growth';
import { currency, limit, monthlyRate, term } from './money';
import type { SavingsInput, SavingsResult } from './types';

function requiredDeposit(
  saved: bigint,
  target: bigint,
  months: number,
  rate: ReturnType<typeof monthlyRate>
) {
  const { numerator, denominator } = rate;
  const growth = (denominator + numerator) ** BigInt(months);
  const scale = denominator ** BigInt(months);
  const remaining = target * scale - saved * growth;
  if (remaining <= 0n) return 0n;
  const deposits =
    numerator === 0n ? BigInt(months) * scale : ((growth - scale) * denominator) / numerator;
  return (remaining + deposits - 1n) / deposits;
}

export function savings(input: SavingsInput): SavingsResult {
  const { parse, format } = currency(input.digits);
  const saved = parse(input.saved);
  const target = parse(input.target);
  const rate = monthlyRate(input.annualRate);
  const months = term(input.months ?? limit);
  const amount =
    input.monthlyAmount === undefined
      ? requiredDeposit(saved, target, months, rate)
      : parse(input.monthlyAmount);
  const already = saved >= target;
  if (already || (amount === 0n && (saved === 0n || rate.numerator === 0n))) {
    return {
      status: already ? 'already-reached' : 'never',
      months: already ? 0 : null,
      monthlyAmount: format(0n),
      finalBalance: format(saved),
      totalContributed: format(saved),
      growth: format(0n),
      yearly: [],
    };
  }
  const monthlyAmount = format(amount);
  const { result, reached } = project(
    {
      principal: input.saved,
      annualRate: input.annualRate,
      months,
      digits: input.digits,
      compounding: 'monthly',
      contribution: { amount: monthlyAmount, frequency: 'monthly', timing: 'end' },
    },
    { target, deposit: amount }
  );
  const elapsed = result.yearly.reduce((sum, row) => sum + row.months, 0);
  return {
    status: !reached ? 'beyond-limit' : elapsed === 1 ? 'within-month' : 'reached',
    months: reached ? elapsed : null,
    monthlyAmount,
    finalBalance: result.finalBalance,
    totalContributed: result.totalContributed,
    growth: result.totalInterest,
    yearly: result.yearly,
  };
}
