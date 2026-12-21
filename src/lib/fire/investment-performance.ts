/** Display figures for cost basis, unrealized gain and XIRR rows from the analytics contract. */
import type { Currency } from '@/lib/constants/currency';
import type { XirrStatus } from '@/lib/contracts/fire-analytics';
import { formatMoneyString, formatPercentString } from './format';

export const XIRR_STATUS_LABELS: Record<Exclude<XirrStatus, 'ok'>, string> = {
  opening_balance_only: 'Not tracked',
  no_cashflows: 'No flows',
  insufficient_cashflows: 'Too early',
  no_sign_change: 'Not computable',
  not_converged: 'Out of range',
};

export type GainTone = 'gain' | 'loss' | 'flat';

export interface PerformanceFigures {
  costBasis: string;
  marketValue: string;
  /** Null when no contribution or withdrawal is recorded, so a gain would be a guess. */
  gain: { amount: string; pct: string | null; tone: GainTone } | null;
  xirr: { text: string; computed: boolean };
}

interface PerformanceRow {
  net_invested: string;
  current_value: string;
  unrealized_gain: string | null;
  unrealized_gain_pct: string | null;
  xirr_pct: string | null;
  xirr_status: XirrStatus;
}

function signed(text: string, amount: string): string {
  return /^-/.test(amount) || !/[1-9]/.test(amount) ? text : `+${text}`;
}

function toneOf(amount: string): GainTone {
  if (!/[1-9]/.test(amount)) return 'flat';
  return amount.startsWith('-') ? 'loss' : 'gain';
}

export function performanceFigures(row: PerformanceRow, currency: Currency): PerformanceFigures {
  const gain = row.unrealized_gain;
  return {
    costBasis: formatMoneyString(row.net_invested, currency),
    marketValue: formatMoneyString(row.current_value, currency),
    gain:
      gain === null
        ? null
        : {
            amount: signed(formatMoneyString(gain, currency), gain),
            pct:
              row.unrealized_gain_pct === null
                ? null
                : signed(formatPercentString(row.unrealized_gain_pct, 2), row.unrealized_gain_pct),
            tone: toneOf(gain),
          },
    xirr:
      row.xirr_status === 'ok'
        ? {
            text: signed(formatPercentString(row.xirr_pct ?? '0', 2), row.xirr_pct ?? '0'),
            computed: true,
          }
        : { text: XIRR_STATUS_LABELS[row.xirr_status], computed: false },
  };
}
