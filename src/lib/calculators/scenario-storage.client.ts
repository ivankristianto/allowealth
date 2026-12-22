import { accepts, blankValues, type CalculatorDefinition, type ScenarioValues } from './scenario';
import { tabStorage } from './stored-scenarios.client';

export interface StoredCalculator {
  current: ScenarioValues | null;
  kept: ScenarioValues | null;
}

function readValues(definition: CalculatorDefinition, stored: unknown): ScenarioValues | null {
  if (!stored || typeof stored !== 'object') return null;
  const values = stored as Record<string, unknown>;
  const checked = Object.entries(blankValues(definition)).map(([name, blank]) => {
    const value = values[name];
    const valid = typeof value === 'string' && accepts(definition.fields[name]!, value);
    return [name, valid ? value : blank];
  });
  return Object.fromEntries(checked);
}

export function loadStored(key: string, definition: CalculatorDefinition): StoredCalculator {
  try {
    const stored = JSON.parse(tabStorage()?.getItem(key) ?? '{}');
    return {
      current: readValues(definition, stored.current),
      kept: readValues(definition, stored.kept),
    };
  } catch {
    return { current: null, kept: null };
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
