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
  /** `category:<id>` or `account:<id>`: the row whose control gets focus if it is still listed. */
  row: string;
  /** "School Fees now counts as Fixed obligation." */
  change: string;
  before: FireFigures;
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
      typeof value.row === 'string' &&
      typeof value.change === 'string' &&
      !!figures &&
      (Object.keys(FIGURE_LABELS) as Array<keyof FireFigures>).every(
        (key) => typeof figures[key] === 'string'
      );
    return ok ? (value as PendingReclassification) : null;
  } catch {
    return null;
  }
}
