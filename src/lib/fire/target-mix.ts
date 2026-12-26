export const TARGET_MIX_CLASSES = ['stock', 'bond', 'mutual_fund', 'gold'] as const;
export type TargetMixClass = (typeof TARGET_MIX_CLASSES)[number];

export const TARGET_MIX_STEP = 5;
export const TARGET_SHARE_MESSAGE = 'Use whole numbers from 0 to 100';
export const TARGET_MIX_TOTAL_MESSAGE = 'The targets must add up to 100%';

export function targetMixTotal(mix: Record<TargetMixClass, number>): number {
  return TARGET_MIX_CLASSES.reduce((total, assetClass) => total + mix[assetClass], 0);
}

export function parseTargetShare(text: string): number | null {
  const value = text.trim();
  if (value === '') return 0;
  return /^\d{1,3}$/.test(value) && Number(value) <= 100 ? Number(value) : null;
}

export function stepTargetShare(text: string, direction: 1 | -1): number {
  const next = (parseTargetShare(text) ?? 0) + direction * TARGET_MIX_STEP;
  return Math.min(100, Math.max(0, next));
}

export type TargetMixDraft = Record<TargetMixClass, number | null>;

export interface TargetMixStatus {
  complete: boolean;
  text: string;
  problem: string | null;
}

export function describeTargetMix(draft: TargetMixDraft): TargetMixStatus {
  const shares = TARGET_MIX_CLASSES.map((assetClass) => draft[assetClass]);
  if (shares.includes(null)) {
    return { complete: false, text: TARGET_SHARE_MESSAGE, problem: TARGET_SHARE_MESSAGE };
  }
  const total = shares.reduce<number>((sum, share) => sum + (share ?? 0), 0);
  if (total === 100) return { complete: true, text: '100%', problem: null };
  const text = `${total}%, ${total < 100 ? 'add' : 'remove'} ${Math.abs(100 - total)}%`;
  return { complete: false, text, problem: `The total is ${text}` };
}
