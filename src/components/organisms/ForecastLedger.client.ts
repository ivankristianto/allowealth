import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

// The phone list and the desktop grid each render every year, so a key names the copy too
function ledgerYearKeys(region: HTMLElement): Array<[string, HTMLDetailsElement]> {
  const seen = new Map<string, number>();
  return Array.from(region.querySelectorAll<HTMLDetailsElement>('details[data-ledger-year]')).map(
    (details) => {
      const year = details.dataset.ledgerYear ?? '';
      const copy = seen.get(year) ?? 0;
      seen.set(year, copy + 1);
      return [`${year}:${copy}`, details];
    }
  );
}

/** Keeps the years the reader had expanded open across the swap. */
export function renderLedger(region: HTMLElement, html: string): void {
  const openKeys = new Set(
    ledgerYearKeys(region)
      .filter(([, details]) => details.open)
      .map(([key]) => key)
  );
  replaceWithSanitizedHtml(region, html);
  for (const [key, details] of ledgerYearKeys(region)) {
    if (openKeys.has(key)) details.open = true;
  }
}
