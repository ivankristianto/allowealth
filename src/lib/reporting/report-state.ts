import type { Currency } from '@/lib/constants/currency';

export interface ReportState {
  range: 'monthly' | 'yearly';
  period: string;
  currency?: Currency;
  userId?: string;
}

/**
 * Build a report URL preserving filter state across sections.
 */
export function buildReportUrl(basePath: string, state: ReportState): string {
  const params = new URLSearchParams();
  params.set('range', state.range);
  params.set('period', state.period);

  if (state.currency) params.set('currency', state.currency);
  if (state.userId) params.set('user_id', state.userId);

  return `${basePath}?${params.toString()}`;
}

/** Report section identifiers. */
export type ReportSection = 'overview' | 'expenses' | 'income';

/** Map section → base path. */
export const REPORT_SECTION_PATHS: Record<ReportSection, string> = {
  overview: '/reports',
  expenses: '/reports/expenses',
  income: '/reports/income',
};
