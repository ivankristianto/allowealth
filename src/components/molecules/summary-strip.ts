import type { Currency } from '@/lib/constants/currency';

export type SummaryTone = 'ink' | 'success' | 'danger' | 'warning' | 'accent' | 'info';

export interface SummaryStripItem {
  key: string;
  label: string;
  /** Phone label when `label` is too long for a third of 390px */
  shortLabel?: string;
  amounts?: Array<{ amount: number | string; currency: Currency }>;
  /** A figure that is not money, such as a percentage; wins over `amounts` */
  value?: string;
  tone?: SummaryTone;
  hint?: string;
  breakdown?: Array<{ label: string; amounts: Array<{ amount: string; currency: Currency }> }>;
  info?: string;
  progress?: number;
}

export const summaryToneClass: Record<SummaryTone, string> = {
  ink: 'text-ink',
  success: 'text-success',
  danger: 'text-danger',
  warning: 'text-warning',
  accent: 'text-accent',
  info: 'text-info',
};

export const summaryToneFill: Record<SummaryTone, string> = {
  ink: 'bg-ink',
  success: 'bg-success',
  danger: 'bg-danger',
  warning: 'bg-warning',
  accent: 'bg-accent',
  info: 'bg-info',
};

/** Positive and zero read as success, negative as danger. */
export function signTone(amount: number): SummaryTone {
  return amount < 0 ? 'danger' : 'success';
}

/** Four figures wrap to two rows of two; up to three share one row. */
export function summaryPhoneColumns(count: number): string {
  if (count >= 4 || count === 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-3';
  return 'grid-cols-1';
}

/** Columns only appear once a full amount fits each card (about 230px of figure plus padding). */
export function summaryCardColumns(count: number): string {
  if (count >= 4) return 'grid-cols-1 @2xl:grid-cols-2 @6xl:grid-cols-4';
  if (count === 3) return 'grid-cols-1 @4xl:grid-cols-3';
  if (count === 2) return 'grid-cols-1 @2xl:grid-cols-2';
  return 'grid-cols-1';
}
