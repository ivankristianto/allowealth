import type { Currency } from '@/lib/constants/currency';
import type { CalculatorTab } from './tabs';
import type { CalculatorView } from './view';

export type ScenarioValues = Readonly<Record<string, string>>;

type Options = readonly [string, ...string[]];

export type FieldRule = (
  | { kind: 'schedule'; value: 'rate' | 'amount' }
  | { kind: 'amount' }
  | { kind: 'rate' }
  | { kind: 'term' }
  | { kind: 'choice'; options: Options }
  | { kind: 'question'; options: Options }
) & { when?: { field: string; is: string } };

export type Evaluation =
  | { state: 'incomplete'; prompt: string }
  | { state: 'invalid'; prompt: string; errors: Record<string, string> }
  | { state: 'ready'; view: CalculatorView };

export interface ChartOutline {
  id: string;
  title: string;
  startAt: 'first' | 'last';
}

export interface CalculatorDefinition {
  id: CalculatorTab;
  fields: Readonly<Record<string, FieldRule>>;
  charts: readonly ChartOutline[];
  example: (currency: Currency) => ScenarioValues;
  evaluate: (values: ScenarioValues, currency: Currency, thisMonth: string) => Evaluation;
}

const PLAIN_VALUE: Record<'amount' | 'rate' | 'term', RegExp> = {
  amount: /^\d{1,15}(\.\d{1,2})?$/,
  rate: /^\d{1,3}(\.\d{1,4})?$/,
  term: /^\d{1,4}$/,
};

export function scheduleEntries(value = '') {
  return value
    ? value.split(',').map((pair) => {
        const [time = '', amount = ''] = pair.split(':');
        return { time, amount };
      })
    : [];
}

export function restoreSchedule(kind: 'rate' | 'amount', value: string): string {
  if (!value) return '';
  return value
    .split(',')
    .map((pair) => {
      const [time = '', amount = '', ...rest] = pair.split(':');
      return [
        PLAIN_VALUE.term.test(time) ? time : '',
        !rest.length && PLAIN_VALUE[kind].test(amount) ? amount : '',
      ].join(':');
    })
    .join(',');
}

export function accepts(rule: FieldRule, value: string): boolean {
  if (rule.kind === 'schedule') return restoreSchedule(rule.value, value) === value;
  return 'options' in rule ? rule.options.includes(value) : PLAIN_VALUE[rule.kind].test(value);
}

export function blankValues({ fields }: Pick<CalculatorDefinition, 'fields'>): ScenarioValues {
  return Object.fromEntries(
    Object.entries(fields).map(([name, rule]) => [name, 'options' in rule ? rule.options[0] : ''])
  );
}

export function isAsked(
  { fields }: Pick<CalculatorDefinition, 'fields'>,
  name: string,
  values: ScenarioValues
): boolean {
  const when = fields[name]?.when;
  return !when || values[when.field] === when.is;
}

export function withQuestionOf(
  { fields }: Pick<CalculatorDefinition, 'fields'>,
  values: ScenarioValues,
  from: ScenarioValues
): ScenarioValues {
  const questions = Object.keys(fields).filter((name) => fields[name]!.kind === 'question');
  return {
    ...values,
    ...Object.fromEntries(questions.map((name) => [name, from[name] ?? values[name] ?? ''])),
  };
}

export function showsOwnValues(
  definition: Pick<CalculatorDefinition, 'fields'>,
  values: ScenarioValues,
  own: readonly string[]
): boolean {
  return own.some(
    (name) => definition.fields[name]?.kind !== 'question' && isAsked(definition, name, values)
  );
}
