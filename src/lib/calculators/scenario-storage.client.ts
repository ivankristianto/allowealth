import type { CalculatorDefinition, Scenario } from './scenario';
import { accepts, blankScenario } from './scenario';
import { scenarioStorage, STORED_CALCULATOR_PREFIX } from './forget-stored.client';

export interface StoredCalculator {
  current: Scenario | null;
  kept: Scenario | null;
}

const keyOf = (scope: string, definition: CalculatorDefinition) =>
  `${STORED_CALCULATOR_PREFIX}${scope}:${definition.id}`;

function readStored(definition: CalculatorDefinition, stored: unknown): Scenario | null {
  if (!stored || typeof stored !== 'object') return null;
  const { values, fromAccount } = stored as { values?: unknown; fromAccount?: unknown };
  if (!values || typeof values !== 'object' || !Array.isArray(fromAccount)) return null;
  const checked = Object.entries(blankScenario(definition).values).map(([name, blank]) => {
    const value = (values as Record<string, unknown>)[name];
    const valid = typeof value === 'string' && accepts(definition.fields[name]!, value);
    return [name, valid ? value : blank];
  });
  return {
    values: Object.fromEntries(checked),
    fromAccount: fromAccount.filter((name) => definition.fields[name]?.kind === 'amount'),
  };
}

export function loadStored(scope: string, definition: CalculatorDefinition): StoredCalculator {
  try {
    const stored = JSON.parse(scenarioStorage()?.getItem(keyOf(scope, definition)) ?? '{}');
    return {
      current: readStored(definition, stored.current),
      kept: readStored(definition, stored.kept),
    };
  } catch {
    return { current: null, kept: null };
  }
}

export function saveStored(
  scope: string,
  definition: CalculatorDefinition,
  stored: StoredCalculator
): void {
  const key = keyOf(scope, definition);
  if (stored.current || stored.kept) scenarioStorage()?.setItem(key, JSON.stringify(stored));
  else scenarioStorage()?.removeItem(key);
}
