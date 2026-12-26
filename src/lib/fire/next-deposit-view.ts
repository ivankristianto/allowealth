import type { NextDepositResponse } from '@/lib/contracts/fire-analytics';
import { ZERO, percentOf, percentString } from '@/lib/finance/money';
import type { TargetMixClass } from './target-mix';
import { ASSET_CLASS_LABELS } from './report-view';

export interface TargetGapRow {
  assetClass: TargetMixClass;
  label: string;
  current: string;
  currentPct: number;
  target: string;
  targetPct: number;
  gap: string;
}

function currentPercent(balance: string, total: string): number {
  return Number(percentString(percentOf(balance, total) ?? ZERO, 1));
}

function gapText(difference: number): string {
  const points = Math.abs(difference);
  if (points === 0) return 'On target';
  return `${points} ${points === 1 ? 'point' : 'points'} ${difference > 0 ? 'above' : 'below'} target`;
}

export function targetGapRows(data: NextDepositResponse): TargetGapRow[] {
  return data.classes.flatMap((row) => {
    if (row.target_pct === null) return [];
    const currentPct = currentPercent(row.balance, data.counted_total);
    return [
      {
        assetClass: row.asset_class,
        label: ASSET_CLASS_LABELS[row.asset_class],
        current: `${currentPct}%`,
        currentPct,
        target: `${row.target_pct}%`,
        targetPct: row.target_pct,
        gap:
          row.current_pct === null
            ? 'No balance yet'
            : gapText(Number((currentPct - row.target_pct).toFixed(1))),
      },
    ];
  });
}

export function nextDepositNotes(data: NextDepositResponse): string[] {
  const notes: string[] = [];
  const { stale_account_count: stale, stale_threshold_days: days } = data;
  if (stale > 0) {
    notes.push(
      `${stale} ${stale === 1 ? 'balance is' : 'balances are'} over ${days} days old, so this may be off.`
    );
  }
  for (const { currency, account_count: count } of data.missing_fx) {
    notes.push(
      count === 1
        ? `1 account in ${currency} has no exchange rate, so it is left out.`
        : `${count} accounts in ${currency} have no exchange rate, so they are left out.`
    );
  }
  if (!data.classes.some((row) => row.current_pct !== null)) {
    notes.push('No counted balance yet, so the split follows your targets.');
  }
  return notes;
}
