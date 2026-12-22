import { currency, monthlyRate, rounded, term } from './money';
import type { CompoundInput, CompoundResult, GrowthYear } from './types';

const intervals = { monthly: 1, quarterly: 3, yearly: 12 };

export function project(
  input: CompoundInput,
  goal?: { target: bigint; deposit: bigint }
): { result: CompoundResult; reached: boolean } {
  const { parse, format } = currency(input.digits);
  const principal = parse(input.principal);
  const target = goal?.target;
  const amount = goal?.deposit ?? parse(input.contribution?.amount ?? '0');
  const rate = monthlyRate(input.annualRate);
  const interval = intervals[input.compounding];
  const months = term(input.months);
  const yearly: GrowthYear[] = [];
  let balance = principal;
  let scale = 1n;
  let accrued = 0n;
  let opening = principal;
  let contributed = 0n;
  let total = principal;
  for (let month = 1; month <= months; month++) {
    const start = input.contribution?.timing === 'start';
    const due = input.contribution?.frequency === 'monthly' || month % 12 === (start ? 1 : 0);
    let deposit = due ? amount : 0n;
    if (start) balance += deposit * scale;
    accrued += balance * rate.numerator;

    if (month % interval === 0 || month === months) {
      balance = balance * rate.denominator + accrued;
      scale *= rate.denominator;
      accrued = 0n;
    }
    const reached = target !== undefined && balance + scale / 2n >= (target - deposit) * scale;
    if (reached) {
      const remaining = target - rounded(balance, scale);
      deposit = remaining > 0n ? remaining : 0n;
    }
    if (!start) balance += deposit * scale;
    contributed += deposit;
    total += deposit;

    if (month % 12 === 0 || month === months || reached) {
      const closing = rounded(balance, scale);
      yearly.push({
        year: yearly.length + 1,
        months: month % 12 || 12,
        opening: format(opening),
        contributed: format(contributed),
        interest: format(closing - opening - contributed),
        closing: format(closing),
      });
      opening = closing;
      contributed = 0n;
      if (reached) break;
    }
  }
  return {
    reached: target !== undefined && opening >= target,
    result: {
      finalBalance: format(opening),
      totalContributed: format(total),
      totalInterest: format(opening - total),
      yearly,
    },
  };
}
