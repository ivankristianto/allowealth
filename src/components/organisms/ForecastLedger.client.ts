import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

export function renderLedger(region: HTMLElement, html: string): void {
  const openYears = new Set(
    Array.from(
      region.querySelectorAll<HTMLDetailsElement>('details[data-ledger-year][open]'),
      (details) => details.dataset.ledgerYear
    )
  );
  replaceWithSanitizedHtml(region, html);
  for (const details of region.querySelectorAll<HTMLDetailsElement>('details[data-ledger-year]')) {
    if (openYears.has(details.dataset.ledgerYear)) details.open = true;
  }
}
