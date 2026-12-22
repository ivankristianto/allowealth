import { formatMoneyString } from '@/lib/fire/format';
import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { compound } from './compound';
import { addAmounts, isZeroAmount, subtractAmounts } from './plain-amount';
import type { CalculatorDefinition, Evaluation, ScenarioValues } from './scenario';
import type { CompoundInput, GrowthYear } from './types';
import type { CalculatorView } from './view';
import { amountProblem, rateProblem, rateText, shareText, termProblem, termText } from './wording';

const FREQUENCIES = ['monthly', 'yearly'] as const;
const TIMINGS = ['end', 'start'] as const;
const COMPOUNDINGS = ['monthly', 'quarterly', 'yearly'] as const;

function monthsBy(yearly: readonly GrowthYear[]): number[] {
  let elapsed = 0;
  return yearly.map((year) => (elapsed += year.months));
}

function compoundView(input: CompoundInput, currency: Currency): CalculatorView {
  const { finalBalance, totalInterest, yearly } = compound(input);
  const money = (amount: string) => formatMoneyString(amount, currency);
  const elapsed = monthsBy(yearly);
  let putIn = input.principal;
  const own = yearly.map((year) => (putIn = addAmounts(putIn, year.deposits)));
  const closing = yearly.map((year) => year.closing);
  const totalPutIn = own.at(-1) ?? input.principal;
  const { contribution } = input;
  const share = isZeroAmount(totalInterest) ? '' : ` (${shareText(totalInterest, finalBalance)})`;

  return {
    lead: `After ${termText(input.months)} you have`,
    figure: money(finalBalance),
    split: [
      { text: `You put in ${money(totalPutIn)}.`, tone: 'own' },
      { text: `Interest adds ${money(totalInterest)}${share}.`, tone: 'growth' },
    ],
    note: { text: 'Assumes the rate stays the same, with no taxes or fees.' },
    scenario: [
      `${money(input.principal)} to start`,
      contribution && `${money(contribution.amount)} ${contribution.frequency}`,
      `${rateText(input.annualRate, currency)} a year for ${termText(input.months)}`,
    ]
      .filter(Boolean)
      .join(', '),
    facts: [
      { label: 'Final balance', amount: finalBalance },
      { label: 'You put in', amount: totalPutIn },
      { label: 'Interest', amount: totalInterest },
    ],
    charts: [
      {
        id: 'balance',
        title: 'Balance by year',
        points: yearly.map((year, index) => ({
          tick: String(year.year),
          name: `After ${termText(elapsed[index]!)}`,
        })),
        series: [
          { label: 'Put in', tone: 'own', mark: 'bar', values: own },
          {
            label: 'Interest',
            tone: 'growth',
            mark: 'bar',
            values: closing.map((amount, index) => subtractAmounts(amount, own[index]!)),
          },
        ],
        total: { label: 'Balance', values: closing },
        keptLine: closing,
        startAt: 'last',
      },
    ],
    table: {
      columns: ['Year', 'Put in', 'Interest', 'Balance'],
      rows: [
        ['Start', money(input.principal), money('0'), money(input.principal)],
        ...yearly.map((year) => [
          year.months < 12 ? `${year.year} (${termText(year.months)})` : String(year.year),
          money(year.deposits),
          money(year.interest),
          money(year.closing),
        ]),
      ],
    },
  };
}

function evaluate(values: ScenarioValues, currency: Currency): Evaluation {
  const { principal = '', contribution = '', rate = '', months = '' } = values;
  const problems = {
    principal: amountProblem(principal, currency),
    contribution: amountProblem(contribution, currency),
    rate: rateProblem(rate, currency),
    months: termProblem(months),
  };
  const errors = Object.fromEntries(
    Object.entries(problems).filter((entry): entry is [string, string] => entry[1] !== null)
  );
  if (Object.keys(errors).length > 0) {
    return { state: 'invalid', prompt: 'Correct the marked field to see the answer.', errors };
  }
  if (isZeroAmount(principal) && isZeroAmount(contribution)) {
    return { state: 'incomplete', prompt: 'Enter a starting amount or a regular contribution.' };
  }
  if (rate === '') return { state: 'incomplete', prompt: 'Enter a yearly rate.' };
  if (months === '') return { state: 'incomplete', prompt: 'Enter how long the money grows.' };

  const input: CompoundInput = {
    principal: principal || '0',
    annualRate: rate,
    months: Number(months),
    digits: CURRENCY_META[currency].decimals,
    compounding: values.compounding as CompoundInput['compounding'],
    contribution: isZeroAmount(contribution)
      ? undefined
      : {
          amount: contribution,
          frequency: values.every as (typeof FREQUENCIES)[number],
          timing: values.at as (typeof TIMINGS)[number],
        },
  };
  return { state: 'ready', view: compoundView(input, currency) };
}

export const compoundCalculator: CalculatorDefinition = {
  id: 'compound',
  fields: {
    principal: { kind: 'amount' },
    contribution: { kind: 'amount' },
    every: { kind: 'choice', options: FREQUENCIES },
    at: { kind: 'choice', options: TIMINGS },
    rate: { kind: 'rate' },
    months: { kind: 'term' },
    compounding: { kind: 'choice', options: COMPOUNDINGS },
  },
  example: (currency) => {
    const large = ['IDR', 'KRW'].includes(currency);
    return {
      principal: large ? '10000000' : '10000',
      contribution: large ? '500000' : '200',
      every: 'monthly',
      at: 'end',
      rate: '5',
      months: '120',
      compounding: 'monthly',
    };
  },
  evaluate,
};
