const PREFIX = 'calculators:';

/** Reading it throws where site data is blocked: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage */
export function tabStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

export function storedScenarioKey(signIn: string, currency: string, calculator: string): string {
  return `${PREFIX}${signIn}:${currency}:${calculator}`;
}

export function forgetStoredScenarios({ except }: { except?: string } = {}): void {
  const storage = tabStorage();
  if (!storage) return;
  for (const key of Object.keys(storage)) {
    const belongsToExcepted = except !== undefined && key.startsWith(`${PREFIX}${except}:`);
    if (key.startsWith(PREFIX) && !belongsToExcepted) storage.removeItem(key);
  }
}
