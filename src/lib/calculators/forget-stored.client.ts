export const STORED_CALCULATOR_PREFIX = 'calculators:';

/** Reading it throws where site data is blocked: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage */
export function scenarioStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

export function forgetStoredCalculators(): void {
  const storage = scenarioStorage();
  if (!storage) return;
  for (const key of Object.keys(storage)) {
    if (key.startsWith(STORED_CALCULATOR_PREFIX)) storage.removeItem(key);
  }
}
