/**
 * What the FIRE report says after a classification change. The figures are the server's own
 * formatted strings, read before and after the reload, so nothing is computed in the browser.
 */
export interface FireFigures {
  annualizedBurn: string;
  investedPlusGold: string;
  fireNumber: string;
}

export const FIGURE_LABELS: Record<keyof FireFigures, string> = {
  annualizedBurn: 'Annualized burn',
  investedPlusGold: 'Invested plus gold',
  fireNumber: 'FIRE number',
};

export interface PendingReclassification {
  path: string;
  scrollY: number;
  /** `category:<id>` or `account:<id>` rows in focus order: the first still listed gets focus. */
  rows: string[];
  /** "School Fees now counts as Fixed obligation." */
  change: string;
  before: FireFigures;
  /** Ids of folded lists the user had unfolded, so the reload shows them the same way. */
  expanded: string[];
}

export function describeReclassification(
  change: string,
  before: FireFigures,
  after: FireFigures
): string {
  const lines = (Object.keys(FIGURE_LABELS) as Array<keyof FireFigures>).map((key) =>
    before[key] === after[key]
      ? `${FIGURE_LABELS[key]} unchanged at ${after[key]}.`
      : `${FIGURE_LABELS[key]} now ${after[key]}, was ${before[key]}.`
  );
  return [`Saved. ${change}`, ...lines].join(' ');
}

export function parsePending(raw: string | null): PendingReclassification | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingReclassification>;
    const figures = value.before;
    const ok =
      typeof value.path === 'string' &&
      typeof value.scrollY === 'number' &&
      Array.isArray(value.rows) &&
      value.rows.every((row) => typeof row === 'string') &&
      typeof value.change === 'string' &&
      (value.expanded === undefined ||
        (Array.isArray(value.expanded) && value.expanded.every((id) => typeof id === 'string'))) &&
      !!figures &&
      (Object.keys(FIGURE_LABELS) as Array<keyof FireFigures>).every(
        (key) => typeof figures[key] === 'string'
      );
    // A note saved before `expanded` existed still settles, with every list folded
    return ok ? ({ ...value, expanded: value.expanded ?? [] } as PendingReclassification) : null;
  } catch {
    return null;
  }
}

/** The saved row, then the rows after it, then those before: a saved row usually leaves the list. */
export function focusOrder(rows: readonly string[], saved: string): string[] {
  const index = rows.indexOf(saved);
  return index < 0 ? [saved] : [saved, ...rows.slice(index + 1), ...rows.slice(0, index).reverse()];
}
