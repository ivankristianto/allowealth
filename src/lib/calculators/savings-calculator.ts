import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { addMonths } from '@/lib/finance/months';
import { formatMoneyString } from '@/lib/fire/format';
import { formatPeriodLabel, shortPeriodLabel } from '@/lib/utils/date';
import { growthRows, growthSeries, type GrowthSeries } from './growth-view';
import { addAmounts, isAmountAbove, isZeroAmount, subtractAmounts } from './plain-amount';
import { savings } from './savings';
import type { CalculatorDefinition, Evaluation, ScenarioValues } from './scenario';
import type { SavingsInput, SavingsResult } from './types';
import type { ComparableFact } from './facts';
import type { CalculatorView, ChartGoal } from './view';
import {
  amountProblem,
  MAX_MONTHS,
  rateProblem,
  rateText,
  shareText,
  termProblem,
  termText,
} from './wording';

const QUESTIONS = ['amount', 'time'] as const;
const SUGGESTED_MONTHS = 120;
const ASSUMPTION =
  'Assumes the return stays the same, with no taxes or fees, and one payment at the end of each month.';

type Answer = Pick<CalculatorView, 'lead' | 'figure' | 'split' | 'note'> & {
  time?: ComparableFact;
  reached?: ChartGoal['reached'];
};

interface Outcome {
  input: SavingsInput;
  result: SavingsResult;
  putIn: string;
  toSave: string;
  money: (amount: string) => string;
  monthName: (months: number) => string;
}

const timeFact = (months: number): ComparableFact => ({
  key: 'time',
  label: 'Time to the target',
  unit: 'months',
  months,
});
const sentences = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ');

function solveAmount({ target, saved, annualRate, digits }: SavingsInput, months: number) {
  return savings({ target, saved, annualRate, digits, months });
}

function alreadyReached({ input, money }: Outcome): Answer {
  const above = isAmountAbove(input.saved, input.target);
  return {
    lead: `To have ${money(input.target)}, you need`,
    figure: 'Nothing more',
    split: [
      { text: `You have ${money(input.saved)}.`, tone: 'own' },
      ...(above
        ? [
            {
              text: `That is ${money(subtractAmounts(input.saved, input.target))} above the target.`,
            },
          ]
        : []),
    ],
    note: {
      strong: 'You already have the target.',
      text: 'Enter a higher target to plan the next step.',
    },
    time: timeFact(0),
    reached: { month: 0, label: 'Reached' },
  };
}

function neverReached({ input, money }: Outcome): Answer {
  const hasSavings = !isZeroAmount(input.saved);
  const suggested = solveAmount(input, SUGGESTED_MONTHS);
  const time = termText(suggested.months ?? SUGGESTED_MONTHS);
  return {
    lead: `Without saving more, you reach ${money(input.target)}`,
    figure: 'Never',
    split: [
      { text: `You have ${money(input.saved)}.`, tone: 'own' },
      { text: `${money(subtractAmounts(input.target, input.saved))} is still missing.` },
    ],
    note: {
      strong: `Saving ${money(suggested.monthlyAmount)} a month gets you there in ${time}.`,
      text: `Enter an amount to save each month${hasSavings ? ', or a yearly return' : ''}.`,
    },
  };
}

function beyondLimit({ input, result, putIn, money }: Outcome): Answer {
  const limit = termText(MAX_MONTHS);
  return {
    lead: `Saving ${money(result.monthlyAmount)} a month, you reach ${money(input.target)}`,
    figure: `Not within ${limit}`,
    split: [
      { text: `You put in ${money(putIn)}.`, tone: 'own' },
      { text: `Growth adds ${money(result.growth)}.`, tone: 'growth' },
      {
        text: `${money(subtractAmounts(input.target, result.finalBalance))} is missing after ${limit}.`,
      },
    ],
    note: {
      strong: `Saving ${money(solveAmount(input, MAX_MONTHS).monthlyAmount)} a month gets you there within ${limit}.`,
      text: 'A lower target or a higher return also shortens the time.',
    },
  };
}

function reached({ input, result, putIn, toSave, money, monthName }: Outcome): Answer {
  const months = result.months ?? 0;
  const month = monthName(months);
  const target = money(input.target);
  const onItsOwn = isZeroAmount(result.totalDeposits);
  const once = !onItsOwn && !isAmountAbove(result.totalDeposits, result.monthlyAmount);
  const sooner = (input.months ?? months) - months;
  const share = isZeroAmount(result.growth)
    ? ''
    : ` (${shareText(result.growth, result.finalBalance)})`;
  const asksAmount = input.months !== undefined;
  const headline = asksAmount
    ? {
        lead: `For ${target} by ${month}, save ${once ? 'once' : 'monthly'}`,
        figure: money(toSave),
      }
    : {
        lead: `You reach ${target} in ${month},${result.status === 'within-month' ? '' : ' after'}`,
        figure: result.status === 'within-month' ? 'Within a month' : termText(months),
      };
  const strong = sentences(
    onItsOwn && 'What you have now grows to the target on its own.',
    sooner > 0 && `That is ${termText(sooner)} sooner than you asked.`
  );
  return {
    ...headline,
    split: [
      { text: `You put in ${money(putIn)}.`, tone: 'own' },
      { text: `Growth adds ${money(result.growth)}${share}.`, tone: 'growth' },
    ],
    note: {
      strong,
      text: sentences(
        !isZeroAmount(input.saved) &&
          !onItsOwn &&
          `What you put in includes the ${money(input.saved)} you have now.`,
        !asksAmount && !onItsOwn && !once && 'The last payment can be smaller.',
        ASSUMPTION
      ),
    },
    time: timeFact(months),
    reached: { month: months, label: `Reached ${month}` },
  };
}

const ANSWERS: Record<SavingsResult['status'], (outcome: Outcome) => Answer> = {
  'already-reached': alreadyReached,
  never: neverReached,
  'beyond-limit': beyondLimit,
  'within-month': reached,
  reached,
};

function balanceNow(saved: string): GrowthSeries {
  return {
    elapsedMonths: [0],
    series: [
      { label: 'Put in', tone: 'own', mark: 'bar', amounts: [saved] },
      { label: 'Growth', tone: 'growth', mark: 'bar', amounts: ['0'] },
    ],
    closing: [saved],
  };
}

function savingsView(input: SavingsInput, currency: Currency, thisMonth: string): CalculatorView {
  const result = savings(input);
  const money = (amount: string) => formatMoneyString(amount, currency);
  const { yearly, monthlyAmount, totalDeposits } = result;
  const asksAmount = input.months !== undefined;
  const paidOnce = !isAmountAbove(totalDeposits, monthlyAmount);
  const toSave = asksAmount && paidOnce ? totalDeposits : monthlyAmount;
  const putIn = addAmounts(input.saved, totalDeposits);
  const { time, reached, ...answer } = ANSWERS[result.status]({
    input,
    result,
    putIn,
    toSave,
    money,
    monthName: (months) => shortPeriodLabel(formatPeriodLabel(addMonths(thisMonth, months))),
  });
  const { elapsedMonths, series, closing } = yearly.length
    ? growthSeries(input.saved, yearly, 'Growth')
    : balanceNow(input.saved);
  const amountFact: ComparableFact = {
    key: 'monthly',
    label: 'Save each month',
    unit: 'money',
    amount: toSave,
  };
  const timeFacts = time ? [time] : [];

  return {
    ...answer,
    scenario: [
      `${money(input.target)} with ${money(input.saved)} saved`,
      asksAmount ? `in ${termText(input.months)}` : `${money(input.monthlyAmount)} a month`,
      `${rateText(input.annualRate, currency)} a year`,
    ].join(', '),
    comparison: {
      headline: asksAmount ? 'monthly' : 'time',
      facts: [
        ...(asksAmount ? [amountFact, ...timeFacts] : [...timeFacts, amountFact]),
        { key: 'putIn', label: 'You put in', unit: 'money', amount: putIn },
        { key: 'growth', label: 'Growth', unit: 'money', amount: result.growth },
      ],
    },
    charts: {
      progress: {
        elapsedMonths,
        series,
        total: { label: 'Saved', amounts: closing },
        lineWhenKept: closing,
        goal: { label: 'Target', amount: input.target, reached },
      },
    },
    tables: { yearly: growthRows(input.saved, yearly, money) },
  };
}

function evaluate(values: ScenarioValues, currency: Currency, thisMonth: string): Evaluation {
  const { question, target = '', saved = '', rate = '', months = '', monthly = '' } = values;
  const asksAmount = question !== 'time';
  const problems = {
    target: amountProblem(target, currency),
    saved: amountProblem(saved, currency),
    rate: rateProblem(rate, currency),
    ...(asksAmount
      ? { months: termProblem(months) }
      : { monthly: amountProblem(monthly, currency) }),
  };
  const errors = Object.fromEntries(
    Object.entries(problems).filter((entry): entry is [string, string] => entry[1] !== null)
  );
  if (Object.keys(errors).length > 0) {
    return { state: 'invalid', prompt: 'Correct the marked field to see the answer.', errors };
  }
  if (isZeroAmount(target)) {
    return { state: 'incomplete', prompt: 'Enter the amount you want to reach.' };
  }
  if (rate === '') {
    return { state: 'incomplete', prompt: 'Enter a yearly return, or 0 for none.' };
  }
  if (asksAmount && months === '') {
    return { state: 'incomplete', prompt: 'Enter when you want to have it.' };
  }
  if (!asksAmount && monthly === '') {
    return { state: 'incomplete', prompt: 'Enter how much you save each month.' };
  }
  const input: SavingsInput = {
    target,
    saved: saved || '0',
    annualRate: rate,
    digits: CURRENCY_META[currency].decimals,
    ...(asksAmount ? { months: Number(months) } : { monthlyAmount: monthly }),
  };
  return { state: 'ready', view: savingsView(input, currency, thisMonth) };
}

export const savingsCalculator: CalculatorDefinition = {
  id: 'savings',
  fields: {
    target: { kind: 'amount' },
    saved: { kind: 'amount' },
    question: { kind: 'question', options: QUESTIONS },
    rate: { kind: 'rate' },
    months: { kind: 'term', when: { field: 'question', is: 'amount' } },
    monthly: { kind: 'amount', when: { field: 'question', is: 'time' } },
  },
  charts: [{ id: 'progress', title: 'Progress to the target', startAt: 'last' }],
  example: (currency) => {
    const large = ['IDR', 'KRW'].includes(currency);
    return {
      target: large ? '300000000' : '30000',
      saved: large ? '40000000' : '4000',
      question: 'amount',
      rate: '5',
      months: '60',
      monthly: large ? '4000000' : '400',
    };
  },
  evaluate,
};
