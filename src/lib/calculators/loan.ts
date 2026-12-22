import { currency, monthlyRate, rounded, term } from './money';
import type { LoanInput, LoanResult } from './types';

type Rate = ReturnType<typeof monthlyRate>;
type Schedule = LoanResult['baseline'];

function charge(amount: bigint, rate: Rate) {
  return rounded(amount * rate.numerator, rate.denominator);
}

export class PaymentPrecisionError extends RangeError {
  constructor() {
    super('Payment must exceed interest at this precision');
    this.name = 'PaymentPrecisionError';
  }
}

function installmentFactor(rate: Rate, months: number) {
  const { numerator, denominator } = rate;
  if (!numerator) return { numerator: 1n, denominator: BigInt(months) };
  const growth = (denominator + numerator) ** BigInt(months);
  const scale = denominator ** BigInt(months);
  return { numerator: numerator * growth, denominator: denominator * (growth - scale) };
}

function ratePlan(input: LoanInput) {
  let remaining = term(input.months);
  const periods = input.ratePeriods.map((period) => {
    const months = term(period.months);
    if (months > remaining) throw new RangeError('Rate periods must cover the loan term');
    const rate = monthlyRate(period.annualRate);
    const factor = input.method === 'annuity' ? installmentFactor(rate, remaining) : null;
    remaining -= months;
    return { months, rate, factor };
  });
  if (remaining) throw new RangeError('Rate periods must cover the loan term');
  return periods;
}

function schedule(
  input: LoanInput,
  periods: ReturnType<typeof ratePlan>,
  extras: Map<number, bigint>,
  monthlyExtra: bigint,
  baselinePayments?: bigint[]
) {
  const { parse, format } = currency(input.digits);
  const original = parse(input.amount);
  if (!original) throw new RangeError('Loan amount must be positive');
  const monthly: Schedule['monthly'] = [];
  const yearly: Schedule['yearly'] = [];
  const payments: Schedule['payments'] = [];
  const installments: bigint[] = [];
  let balance = original;
  let totalInterest = 0n;
  let yearOpening = original;
  let yearInterest = 0n;
  let yearExtra = 0n;
  function row(opening: bigint, interest: bigint, extra: bigint) {
    const principal = opening - balance;
    return {
      opening: format(opening),
      principal: format(principal),
      interest: format(interest),
      extra: format(extra),
      payment: format(principal + interest),
      closing: format(balance),
    };
  }
  for (const { months, rate, factor } of periods) {
    if (!balance) break;
    const payment =
      baselinePayments?.[payments.length] ??
      (factor
        ? rounded(balance * factor.numerator, factor.denominator)
        : rounded(original, BigInt(input.months)) + charge(original, rate));
    installments.push(payment);
    payments.push({ startMonth: monthly.length + 1, payment: format(payment) });
    for (let i = 0; i < months && balance; i++) {
      const month = monthly.length + 1;
      const opening = balance;
      const interest = charge(input.method === 'flat' ? original : balance, rate);
      const regular =
        month === input.months || payment >= interest + balance ? balance : payment - interest;
      const requested = monthlyExtra + (extras.get(month) ?? 0n);
      const extra = requested > balance - regular ? balance - regular : requested;
      if (regular + extra <= 0n && interest > 0n) throw new PaymentPrecisionError();
      balance -= regular + extra;
      totalInterest += interest;
      yearInterest += interest;
      yearExtra += extra;
      monthly.push({ month, ...row(opening, interest, extra) });
      if (month % 12 === 0 || !balance) {
        yearly.push({
          year: yearly.length + 1,
          months: month % 12 || 12,
          ...row(yearOpening, yearInterest, yearExtra),
        });
        yearOpening = balance;
        yearInterest = 0n;
        yearExtra = 0n;
      }
    }
  }
  return {
    installments,
    interestUnits: totalInterest,
    result: {
      payments,
      monthly,
      yearly,
      payoffMonth: monthly.length,
      totalInterest: format(totalInterest),
      totalPaid: format(original + totalInterest),
    },
  };
}

export function loan(input: LoanInput): LoanResult {
  const { parse, format } = currency(input.digits);
  const periods = ratePlan(input);
  const extras = new Map<number, bigint>();
  for (const { month, amount } of input.extraPayments ?? []) {
    if (term(month) > input.months) throw new RangeError('Extra payment outside term');
    extras.set(month, (extras.get(month) ?? 0n) + parse(amount));
  }
  const monthly = parse(input.extraMonthly ?? '0');
  const standard = schedule(input, periods, new Map(), 0n);
  const actual =
    monthly || extras.size
      ? schedule(input, periods, extras, monthly, standard.installments)
      : standard;
  return {
    ...actual.result,
    baseline: standard.result,
    monthsSaved: standard.result.payoffMonth - actual.result.payoffMonth,
    interestSaved: format(standard.interestUnits - actual.interestUnits),
  };
}
