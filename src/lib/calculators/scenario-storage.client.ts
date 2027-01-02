import {
  restoreSchedule,
  accepts,
  blankValues,
  type CalculatorDefinition,
  type ScenarioValues,
} from './scenario';
import { tabStorage } from './stored-scenarios.client';

export interface StoredCalculator {
  current: ScenarioValues | null;
  own: string[];
  kept: ScenarioValues | null;
}

function readValues(definition: CalculatorDefinition, stored: unknown): ScenarioValues | null {
  if (!stored || typeof stored !== 'object') return null;
  const values = stored as Record<string, unknown>;
  const checked = Object.entries(blankValues(definition)).map(([name, blank]) => {
    const value = values[name];
    const rule = definition.fields[name]!;
    if (typeof value !== 'string') return [name, blank];
    if (rule.kind === 'schedule') return [name, restoreSchedule(rule.value, value)];
    return [name, accepts(rule, value) ? value : blank];
  });
  return Object.fromEntries(checked);
}

function readOwn(definition: CalculatorDefinition, stored: unknown): string[] {
  const names = Object.keys(definition.fields);
  return Array.isArray(stored) ? names.filter((name) => stored.includes(name)) : names;
}

export function loadStored(key: string, definition: CalculatorDefinition): StoredCalculator {
  try {
    const stored = JSON.parse(tabStorage()?.getItem(key) ?? '{}');
    return {
      current: readValues(definition, stored.current),
      own: stored.current ? readOwn(definition, stored.own) : [],
      kept: readValues(definition, stored.kept),
    };
  } catch {
    return { current: null, own: [], kept: null };
  }
}

export function saveStored(key: string, stored: StoredCalculator): void {
  try {
    const storage = tabStorage();
    storage?.removeItem(key);
    if (stored.current || stored.kept) storage?.setItem(key, JSON.stringify(stored));
  } catch (error) {
    console.warn('Calculator inputs are not kept for a reload:', error);
  }
}
