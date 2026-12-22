import type { Currency } from '@/lib/constants/currency';
import type { CalculatorTab } from './tabs';
import type { CalculatorView } from './view';

export type ScenarioValues = Readonly<Record<string, string>>;

type Options = readonly [string, ...string[]];

export type FieldRule = (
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

export interface CalculatorDefinition {
  id: CalculatorTab;
  fields: Readonly<Record<string, FieldRule>>;
  example: (currency: Currency) => ScenarioValues;
  evaluate: (values: ScenarioValues, currency: Currency, thisMonth: string) => Evaluation;
}

export interface Scenario {
  values: ScenarioValues;
  fromAccount: readonly string[];
}

export const CURRENCY_PARAM = 'currency';
const FROM_ACCOUNT = 'account';
const PLAIN_VALUE: Record<'amount' | 'rate' | 'term', RegExp> = {
  amount: /^\d{1,15}(\.\d{1,2})?$/,
  rate: /^\d{1,3}(\.\d{1,4})?$/,
  term: /^\d{1,4}$/,
};

export function accepts(rule: FieldRule, value: string): boolean {
  return 'options' in rule ? rule.options.includes(value) : PLAIN_VALUE[rule.kind].test(value);
}

export function blankScenario({ fields }: CalculatorDefinition): Scenario {
  const values = Object.entries(fields).map(([name, rule]) => [
    name,
    'options' in rule ? rule.options[0] : '',
  ]);
  return { values: Object.fromEntries(values), fromAccount: [] };
}

export function isAsked(
  { fields }: CalculatorDefinition,
  name: string,
  values: ScenarioValues
): boolean {
  const when = fields[name]?.when;
  return !when || values[when.field] === when.is;
}

export function withQuestionOf(
  { fields }: CalculatorDefinition,
  values: ScenarioValues,
  from: ScenarioValues
): ScenarioValues {
  const questions = Object.keys(fields).filter((name) => fields[name]!.kind === 'question');
  return {
    ...values,
    ...Object.fromEntries(questions.map((name) => [name, from[name] ?? values[name] ?? ''])),
  };
}

export function readScenario(
  params: URLSearchParams,
  definition: CalculatorDefinition
): Scenario | null {
  const names = Object.keys(definition.fields).filter((name) => params.has(name));
  if (names.length === 0) return null;
  const blank = blankScenario(definition);
  const values: Record<string, string> = { ...blank.values };
  const fromAccount: string[] = [];
  for (const name of names) {
    const rule = definition.fields[name]!;
    const value = params.get(name) ?? '';
    if (rule.kind === 'amount' && value === FROM_ACCOUNT) fromAccount.push(name);
    else if (accepts(rule, value)) values[name] = value;
  }
  return { values, fromAccount };
}

export function evaluateScenario(
  definition: CalculatorDefinition,
  { values, fromAccount }: Scenario,
  currency: Currency,
  thisMonth: string
): Evaluation {
  if (fromAccount.some((name) => !values[name] && isAsked(definition, name, values))) {
    return {
      state: 'incomplete',
      prompt: 'This link leaves out an amount copied from an account. Enter it to see the answer.',
    };
  }
  return definition.evaluate(values, currency, thisMonth);
}

function clearScenario(params: URLSearchParams, definition: CalculatorDefinition): void {
  for (const name of Object.keys(definition.fields)) params.delete(name);
  params.delete(CURRENCY_PARAM);
}

export function writeScenario(
  params: URLSearchParams,
  definition: CalculatorDefinition,
  scenario: Scenario,
  currency: Currency
): void {
  clearScenario(params, definition);
  const blank = blankScenario(definition).values;
  const names = Object.keys(definition.fields);
  if (names.every((name) => scenario.values[name] === blank[name])) return;
  for (const name of names) {
    const value = scenario.fromAccount.includes(name) ? FROM_ACCOUNT : scenario.values[name];
    if (value) params.set(name, value);
  }
  params.set(CURRENCY_PARAM, currency);
}
