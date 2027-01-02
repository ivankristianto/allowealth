import { describe, expect, test } from 'bun:test';
import { compareFacts, headlineDifference } from './facts';
import { savings } from './savings';
import { savingsCalculator } from './savings-calculator';
import type { CalculatorView } from './view';

const base = {
  question: 'amount',
  target: '1200',
  saved: '0',
  rate: '0',
  months: '12',
  monthly: '100',
};

const evaluate = (values: Partial<typeof base>) =>
  savingsCalculator.evaluate({ ...base, ...values }, 'USD', '2026-12');

function view(values: Partial<typeof base> = {}): CalculatorView {
  const evaluation = evaluate(values);
  if (evaluation.state !== 'ready') throw new Error(`Expected an answer, got ${evaluation.state}`);
  return evaluation.view;
}

const goalOf = ({ charts }: CalculatorView) => charts.progress!.goal!;
const barsOf = ({ charts }: CalculatorView) =>
  charts.progress!.series.map(({ amounts }) => amounts);

describe('how much a month', () => {
  test('names the amount, the month it is reached and both parts', () => {
    const answer = view({ target: '30000', saved: '4000', rate: '5', months: '60' });
    const maths = savings({ target: '30000', saved: '4000', annualRate: '5', months: 60 });
    expect(maths).toMatchObject({
      monthlyAmount: '365.66',
      totalDeposits: '21939.06',
      growth: '4060.94',
    });
    expect(answer).toMatchObject({
      lead: 'For $30,000 by Dec 2031, save monthly',
      figure: '$365.66',
      split: [
        { text: 'You put in $25,939.06.', tone: 'own' },
        { text: 'Growth adds $4,060.94 (14%).', tone: 'growth' },
      ],
    });
    expect(answer.note.text).toContain('includes the $4,000 you have now');
    expect(goalOf(answer)).toEqual({
      label: 'Target',
      amount: '30000',
      reached: { month: 60, label: 'Reached Dec 2031' },
    });
    expect(answer.tables.yearly).toHaveLength(6);
  });

  test('a single month asks for one payment', () => {
    expect(view({ months: '1' })).toMatchObject({
      lead: 'For $1,200 by Jan 2027, save once',
      figure: '$1,200',
    });
  });

  test('one payment is what the table deposits, not the rounded monthly amount', () => {
    const answer = view({ target: '1000', saved: '995', rate: '1', months: '1' });
    expect(answer).toMatchObject({ lead: 'For $1,000 by Jan 2027, save once', figure: '$4.17' });
    expect(answer.tables.yearly!.at(-1)![1]).toBe('$4.17');
    expect(answer.comparison.facts[0]).toMatchObject({ key: 'monthly', amount: '4.17' });
  });

  test('asks for nothing when rounding already covers the last cent', () => {
    const answer = view({ target: '1000', saved: '999.16', rate: '1.005', months: '1' });
    expect(answer).toMatchObject({
      figure: '$0',
      note: { strong: 'What you have now grows to the target on its own.' },
    });
    expect(answer.tables.yearly!.at(-1)![1]).toBe('$0');
    expect(answer.comparison.facts[0]).toMatchObject({ key: 'monthly', amount: '0.00' });
  });

  test('shows the months it takes when growth alone needs fewer than asked', () => {
    const answer = view({ target: '1020', saved: '1000', rate: '12', months: '12' });
    expect(answer).toMatchObject({
      lead: 'For $1,020 by Feb 2027, save monthly',
      figure: '$0',
      note: {
        strong:
          'What you have now grows to the target on its own. That is 10 months sooner than you asked.',
      },
    });
    expect(answer.comparison.facts[1]).toMatchObject({ key: 'time', months: 2 });
  });

  test('ignores a value typed for the other question', () => {
    expect(evaluate({ monthly: '9000000000000' }).state).toBe('ready');
    expect(evaluate({ question: 'time', months: '900' }).state).toBe('ready');
  });
});

describe('how long', () => {
  const time = (values: Partial<typeof base>) => view({ question: 'time', ...values });

  test('names the time, the month and a last part-year', () => {
    const answer = time({ monthly: '80' });
    expect(answer).toMatchObject({
      lead: 'You reach $1,200 in Mar 2028, after',
      figure: '1 year 3 months',
      split: [{ text: 'You put in $1,200.' }, { text: 'Growth adds $0.' }],
    });
    expect(barsOf(answer)[0]).toEqual(['960.00', '1200.00']);
    expect(answer.tables.yearly!.at(-1)![0]).toBe('2 (3 months)');
    expect(answer.comparison).toMatchObject({
      headline: 'time',
      facts: [{ key: 'time', months: 15 }, { key: 'monthly' }, { key: 'putIn' }, { key: 'growth' }],
    });
  });

  test('reached within a month', () => {
    const answer = time({ saved: '1150' });
    expect(answer).toMatchObject({
      lead: 'You reach $1,200 in Jan 2027,',
      figure: 'Within a month',
    });
    expect(goalOf(answer).reached).toEqual({ month: 1, label: 'Reached Jan 2027' });
  });

  test('already reached needs nothing more and shows the balance against the target', () => {
    const answer = time({ saved: '1500' });
    expect(answer).toMatchObject({
      figure: 'Nothing more',
      split: [{ text: 'You have $1,500.' }, { text: 'That is $300 above the target.' }],
      note: { strong: 'You already have the target.' },
    });
    expect(barsOf(answer)).toEqual([['1500'], ['0']]);
    expect(goalOf(answer).reached).toEqual({ month: 0, label: 'Reached' });
    expect(view({ saved: '1200' }).split).toEqual([{ text: 'You have $1,200.', tone: 'own' }]);
  });

  test('never reached says what would change it', () => {
    const answer = time({ saved: '600', monthly: '0' });
    expect(answer).toMatchObject({
      lead: 'Without saving more, you reach $1,200',
      figure: 'Never',
      split: [{ text: 'You have $600.' }, { text: '$600 is still missing.' }],
      note: {
        strong: 'Saving $5 a month gets you there in 10 years.',
        text: 'Enter an amount to save each month, or a yearly return.',
      },
    });
    expect(goalOf(answer).reached).toBeUndefined();
    expect(time({ monthly: '0', rate: '5' }).note.text).toBe('Enter an amount to save each month.');
  });

  test('never states the months the suggested amount really takes', () => {
    const goal = { target: '1000', saved: '999.99' };
    expect(time({ ...goal, monthly: '0' }).note.strong).toBe(
      'Saving $0.01 a month gets you there in 1 month.'
    );
    expect(time({ ...goal, monthly: '0.01' }).figure).toBe('Within a month');
  });

  test('beyond 50 years gives the amount that would get there', () => {
    const answer = time({ target: '60000', monthly: '10' });
    expect(answer).toMatchObject({
      lead: 'Saving $10 a month, you reach $60,000',
      figure: 'Not within 50 years',
      split: [
        { text: 'You put in $6,000.' },
        { text: 'Growth adds $0.' },
        { text: '$54,000 is missing after 50 years.' },
      ],
      note: { strong: 'Saving $100 a month gets you there within 50 years.' },
    });
    expect(answer.charts.progress!.elapsedMonths).toHaveLength(50);
    expect(goalOf(answer).reached).toBeUndefined();
    expect(time({ target: '60000', monthly: '100' }).figure).toBe('50 years');
  });
});

describe('comparing', () => {
  const compare = (now: CalculatorView, kept: CalculatorView) => ({
    headline: headlineDifference(now.comparison, kept.comparison, 'USD'),
    facts: Object.fromEntries(
      compareFacts(now.comparison, kept.comparison, 'USD').map((fact) => [
        fact.key,
        fact.difference,
      ])
    ),
  });

  test('two terms differ in the monthly amount and in time', () => {
    const { headline, facts } = compare(view({ months: '24' }), view());
    expect(headline).toBe('-$50');
    expect(facts).toMatchObject({ monthly: '-$50', time: '+1 year' });
  });

  test('the two questions share facts of the same unit but no headline', () => {
    const { headline, facts } = compare(view({ question: 'time', monthly: '50' }), view());
    expect(headline).toBeNull();
    expect(facts).toMatchObject({ monthly: '-$50', time: '+1 year' });
  });

  test('a scenario that never gets there has no time to compare', () => {
    const { headline, facts } = compare(
      view({ question: 'time', monthly: '0' }),
      view({ question: 'time' })
    );
    expect(headline).toBeNull();
    expect(facts.time).toBeNull();
  });
});

describe('unfinished and wrong values', () => {
  test('asks for each missing value', () => {
    const missing: [Partial<typeof base>, string][] = [
      [{ target: '' }, 'Enter the amount you want to reach.'],
      [{ rate: '' }, 'Enter a yearly return, or 0 for none.'],
      [{ months: '' }, 'Enter when you want to have it.'],
      [{ question: 'time', monthly: '' }, 'Enter how much you save each month.'],
    ];
    for (const [values, prompt] of missing) {
      expect(evaluate(values)).toEqual({ state: 'incomplete', prompt });
    }
  });

  test('marks only the fields of the question', () => {
    const wrong = { months: '601', monthly: '9000000000000' };
    const errorsFor = (question: string) => {
      const evaluation = evaluate({ ...wrong, question });
      return evaluation.state === 'invalid' ? Object.keys(evaluation.errors) : [];
    };
    expect(errorsFor('amount')).toEqual(['months']);
    expect(errorsFor('time')).toEqual(['monthly']);
  });

  test('the example answers both questions in every kind of currency', () => {
    for (const currency of ['IDR', 'USD', 'KRW'] as const) {
      for (const question of ['amount', 'time']) {
        const values = { ...savingsCalculator.example(currency), question };
        expect(savingsCalculator.evaluate(values, currency, '2026-12')).toMatchObject({
          state: 'ready',
          view: {
            charts: {
              progress: {
                goal: {
                  reached: {
                    label: question === 'amount' ? 'Reached Dec 2031' : 'Reached Aug 2031',
                  },
                },
              },
            },
          },
        });
      }
    }
  });
});
