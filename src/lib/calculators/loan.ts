import { currency, monthlyRate, rounded, term } from './money';
import type { LoanInput, LoanResult } from './types';

type Rate = ReturnType<typeof monthlyRate>;
type Schedule = LoanResult['baseline'];

function charge(amount: bigint, rate: Rate) {
  return rounded(amount * rate.numerator, rate.denominator);
}

const precision = 128n;
const unit = 1n << precision;

function discountFactor(rate: Rate, months: number) {
  let factor = unit;
  let base = (unit * rate.denominator) / (rate.denominator + rate.numerator);
  for (let exponent = months; exponent > 0; exponent = Math.floor(exponent / 2)) {
    if (exponent % 2) factor = (factor * base) >> precision;
    base = (base * base) >> precision;
  }
  return factor;
}

function annuity(balance: bigint, months: number, rate: Rate, discount: bigint) {
  const { numerator, denominator } = rate;
  if (!numerator) return rounded(balance, BigInt(months));
  const scaledInterest = balance * numerator * unit;
  const lower = rounded(scaledInterest, denominator * (unit - discount));
  const maxTruncation = 2n * BigInt(months);
  const upper = rounded(scaledInterest, denominator * (unit - discount - maxTruncation));
  if (lower === upper) return lower;
  const growth = (denominator + numerator) ** BigInt(months);
  const scale = denominator ** BigInt(months);
  return rounded(balance * numerator * growth, denominator * (growth - scale));
}

function ratePlan(input: LoanInput) {
  let remaining = term(input.months);
  const periods = input.ratePeriods.map((period) => {
    const months = term(period.months);
    if (months > remaining) throw new RangeError('Rate periods must cover the loan term');
    const rate = monthlyRate(period.annualRate);
    const discount = input.method === 'annuity' ? discountFactor(rate, remaining) : 0n;
    remaining -= months;
    return { months, rate, discount };
  });
  if (remaining) throw new RangeError('Rate periods must cover the loan term');
  return periods;
}

function schedule(
  input: LoanInput,
  periods: ReturnType<typeof ratePlan>,
  extras: Map<number, bigint>,
  monthlyExtra: bigint
) {
  const { parse, format } = currency(input.digits);
  const original = parse(input.amount);
  if (!original) throw new RangeError('Loan amount must be positive');
  const monthly: Schedule['monthly'] = [];
  const yearly: Schedule['yearly'] = [];
  const payments: Schedule['payments'] = [];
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
  for (const { months, rate, discount } of periods) {
    if (!balance) break;
    const payment =
      input.method === 'flat'
        ? rounded(original, BigInt(input.months)) + charge(original, rate)
        : annuity(balance, input.months - monthly.length, rate, discount);
    payments.push({ startMonth: monthly.length + 1, payment: format(payment) });
    for (let i = 0; i < months && balance; i++) {
      const month = monthly.length + 1;
      const opening = balance;
      const interest = charge(input.method === 'flat' ? original : balance, rate);
      const regular =
        month === input.months || payment >= interest + balance ? balance : payment - interest;
      const requested = monthlyExtra + (extras.get(month) ?? 0n);
      const extra = requested > balance - regular ? balance - regular : requested;
      if (regular + extra <= 0n && interest > 0n)
        throw new RangeError('Payment must exceed interest at this precision');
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
    interestUnits: totalInterest,
    payments,
    monthly,
    yearly,
    payoffMonth: monthly.length,
    totalInterest: format(totalInterest),
    totalPaid: format(original + totalInterest),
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
  const { interestUnits: standardInterest, ...baseline } = standard;
  const { interestUnits, ...actual } =
    monthly || extras.size ? schedule(input, periods, extras, monthly) : standard;
  return {
    ...actual,
    baseline,
    monthsSaved: baseline.payoffMonth - actual.payoffMonth,
    interestSaved: format(standardInterest - interestUnits),
  };
}
