import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import { currency as moneyUnits } from './money';
import { yearEnds } from './growth-view';
import { loan, PaymentPrecisionError } from './loan';
import { isAmountAbove, isZeroAmount, subtractAmounts } from './plain-amount';
import {
  scheduleEntries,
  type CalculatorDefinition,
  type Evaluation,
  type ScenarioValues,
} from './scenario';
import type { LoanInput, LoanResult } from './types';
import type { CalculatorView } from './view';
import { monthName, amountProblem, rateProblem, rateText, termProblem, termText } from './wording';

export const yearColumns = [
  'Year',
  'Paid',
  'Principal',
  'Interest',
  'Extra included',
  'Still owed',
];
export const monthColumns = [
  'Month',
  'Paid',
  'Instalment',
  'Extra',
  'Principal',
  'Interest',
  'Still owed',
];

function charts(input: LoanInput, result: LoanResult, extras: boolean): CalculatorView['charts'] {
  const { yearly, baseline } = result;
  const paidMonths = yearEnds(yearly);
  const elapsedMonths = [0, ...new Set([...paidMonths, ...yearEnds(baseline.yearly)])].sort(
    (a, b) => a - b
  );
  const balances = elapsedMonths.map((month) =>
    month === 0 ? input.amount : (result.monthly[month - 1]?.closing ?? null)
  );
  return {
    owed: {
      elapsedMonths,
      series: [
        { label: 'Balance', tone: 'balance', mark: 'line', amounts: balances },
        ...(extras
          ? ([
              {
                label: 'Without extras',
                tone: 'baseline',
                mark: 'line',
                amounts: elapsedMonths.map((month) =>
                  month === 0 ? input.amount : baseline.monthly[month - 1]!.closing
                ),
              },
            ] as const)
          : []),
      ],
      lineWhenKept: balances,
    },
    paid: {
      elapsedMonths: paidMonths,
      series: [
        {
          label: 'Principal',
          tone: 'own',
          mark: 'bar',
          amounts: yearly.map((row) => row.principal),
        },
        {
          label: 'Interest',
          tone: 'growth',
          mark: 'bar',
          amounts: yearly.map((row) => row.interest),
        },
      ],
      total: { label: 'Paid', amounts: yearly.map((row) => row.payment) },
    },
  };
}

function loanView(input: LoanInput, currency: Currency, thisMonth: string): CalculatorView {
  const result = loan(input);
  const {
    payments,
    monthly,
    yearly,
    payoffMonth,
    totalPaid,
    totalInterest,
    monthsSaved,
    interestSaved,
  } = result;
  const money = (amount: string) => formatMoneyString(amount, currency);
  const first = monthly[0]!;
  const last = monthly.at(-1)!;
  const extra = input.extraMonthly ?? '0';
  const monthlyExtra = isAmountAbove(extra, first.extra) ? first.extra : extra;
  const once = subtractAmounts(first.extra, monthlyExtra);
  const regular = subtractAmounts(first.payment, once);
  const planned = input.extraPayments ?? [];
  const applied = planned.filter((entry) => entry.month <= payoffMonth);
  const missed = planned.filter((entry) => entry.month > payoffMonth);
  const extras = !isZeroAmount(monthlyExtra) || applied.length > 0;
  const instalment = (row: typeof first) => subtractAmounts(row.payment, row.extra);
  const changes = payments
    .slice(1)
    .map(
      ({ startMonth, payment }) =>
        `The instalment changes to ${money(payment)} in month ${startMonth}.`
    );
  const rates = input.ratePeriods.map(
    (period) => rateText(period.annualRate, currency) + ' for ' + termText(period.months)
  );
  return {
    lead: 'Monthly payment starting ' + monthName(thisMonth, 1),
    figure: money(regular),
    split: [
      {
        text:
          money(instalment(first)) +
          ' instalment' +
          (isZeroAmount(monthlyExtra) ? '' : ' + ' + money(monthlyExtra) + ' extra each month') +
          '.',
      },
      ...(!isZeroAmount(once)
        ? [{ text: `First payment ${money(first.payment)} including ${money(once)} one-off.` }]
        : []),
      { text: 'Paid off in ' + monthName(thisMonth, payoffMonth) + '.' },
      { text: money(totalInterest) + ' interest.' },
    ],
    details: [
      ...changes,
      ...missed.map(
        (entry) => `The one-off in month ${entry.month} falls after payoff and is excluded.`
      ),
    ].join(' '),
    tableSummaries: {
      yearly: `Final payment in month ${payoffMonth} is ${money(last.payment)}. Total paid is ${money(totalPaid)}.`,
    },
    note:
      extras && !monthsSaved && isZeroAmount(interestSaved)
        ? { text: 'These extras do not change the payoff month or total interest.' }
        : extras
          ? {
              strong: `You save ${money(interestSaved)} in interest and ${monthsSaved} month${monthsSaved === 1 ? '' : 's'}.`,
              text: 'This assumes your lender drops the remaining interest after early payoff and charges no fee. Many lenders do not. Check your agreement.',
            }
          : { text: 'Assumes your first payment is next month and excludes fees.' },
    scenario: [
      money(input.amount),
      input.method,
      ...rates,
      ...(isZeroAmount(extra) ? [] : [money(extra) + ' extra per month']),
      ...applied.map((row) => money(row.amount) + ' in month ' + row.month),
    ].join(', '),
    comparison: {
      headline: 'regular',
      facts: [
        { key: 'regular', label: 'Starting monthly payment', unit: 'money', amount: regular },
        { key: 'term', label: 'Time to payoff', unit: 'months', months: payoffMonth },
        { key: 'interest', label: 'Total interest', unit: 'money', amount: totalInterest },
        { key: 'paid', label: 'Total paid', unit: 'money', amount: totalPaid },
      ],
    },
    charts: charts(input, result, extras),
    tables: {
      yearly: yearly.map((row) => [
        row.months === 12 ? String(row.year) : row.year + ' (' + termText(row.months) + ')',
        money(row.payment),
        money(row.principal),
        money(row.interest),
        money(row.extra),
        money(row.closing),
      ]),
      get monthly() {
        return monthly.map((row) => [
          String(row.month),
          money(row.payment),
          money(instalment(row)),
          money(row.extra),
          money(row.principal),
          money(row.interest),
          money(row.closing),
        ]);
      },
    },
  };
}

function evaluate(values: ScenarioValues, currency: Currency, thisMonth: string): Evaluation {
  const { amount = '', months = '', rate = '', extra = '' } = values;
  const term = Number(months);
  const problems: Record<string, string | null> = {
    amount: amountProblem(amount, currency),
    months: termProblem(months),
    rate: rateProblem(rate, currency),
    extra: amountProblem(extra, currency),
  };
  if (problems.amount)
    return { state: 'invalid', errors: { amount: problems.amount }, prompt: problems.amount };
  if (!amount || !moneyUnits(CURRENCY_META[currency].decimals).parse(amount))
    return { state: 'incomplete', prompt: 'Enter a loan amount above zero.' };
  if (!months) return { state: 'incomplete', prompt: 'Enter the loan term.' };
  if (problems.months)
    return { state: 'invalid', errors: { months: problems.months }, prompt: problems.months };
  const ratePeriods: LoanInput['ratePeriods'] = [];
  let elapsed = 0;
  let annualRate = rate;
  for (const [index, change] of scheduleEntries(values.changes).entries()) {
    if (!change.time && !change.amount) continue;
    const after = Number(change.time);
    if (!Number.isInteger(after) || after <= elapsed || after >= term)
      problems['changes.' + index + '.time'] =
        'Enter a time after ' + (termText(elapsed) || 'the start') + ' and before the loan ends.';
    problems['changes.' + index + '.value'] = change.amount
      ? rateProblem(change.amount, currency)
      : 'Enter the new yearly rate.';
    if (problems[`changes.${index}.time`] || problems[`changes.${index}.value`]) continue;
    ratePeriods.push({ months: after - elapsed, annualRate });
    annualRate = change.amount;
    elapsed = after;
  }
  ratePeriods.push({ months: term - elapsed, annualRate });
  const extraPayments = scheduleEntries(values.oneOff).flatMap((entry, index) => {
    if (!entry.time && !entry.amount) return [];
    const month = Number(entry.time);
    if (!Number.isInteger(month) || month < 1 || month > term)
      problems['oneOff.' + index + '.time'] = 'Choose a payment month within the loan term.';
    problems['oneOff.' + index + '.value'] = isZeroAmount(entry.amount)
      ? 'Enter an extra payment above zero.'
      : amountProblem(entry.amount, currency);
    return [{ month, amount: entry.amount }];
  });
  const errors = Object.fromEntries(
    Object.entries(problems).filter((item): item is [string, string] => Boolean(item[1]))
  );
  if (Object.keys(errors).length)
    return { state: 'invalid', prompt: 'Correct the marked field to see the answer.', errors };
  if (!rate) return { state: 'incomplete', prompt: 'Enter a yearly rate.' };
  try {
    return {
      state: 'ready',
      view: loanView(
        {
          amount,
          months: term,
          method: values.method === 'flat' ? 'flat' : 'annuity',
          digits: CURRENCY_META[currency].decimals,
          ratePeriods,
          extraMonthly: extra || '0',
          extraPayments,
        },
        currency,
        thisMonth
      ),
    };
  } catch (error) {
    if (!(error instanceof PaymentPrecisionError)) throw error;
    const message =
      'At ' +
      currency +
      ' precision the instalment cannot cover interest and reduce the balance. Try a shorter term or a lower rate.';
    return {
      state: 'invalid',
      prompt: 'The instalment cannot reduce the balance.',
      errors: { months: message },
    };
  }
}

export const loanCalculator: CalculatorDefinition = {
  id: 'loan',
  charts: [
    { id: 'owed', title: 'What you still owe', startAt: 'first' },
    { id: 'paid', title: 'What each year pays for', startAt: 'first' },
  ],
  fields: {
    amount: { kind: 'amount' },
    months: { kind: 'term' },
    method: { kind: 'choice', options: ['annuity', 'flat'] },
    rate: { kind: 'rate' },
    changes: { kind: 'schedule', value: 'rate' },
    extra: { kind: 'amount' },
    oneOff: { kind: 'schedule', value: 'amount' },
  },
  example: (currency) => ({
    amount: ['IDR', 'KRW'].includes(currency) ? '600000000' : '200000',
    months: '180',
    method: 'annuity',
    rate: '4',
    changes: '',
    extra: '',
    oneOff: '',
  }),
  evaluate,
};
