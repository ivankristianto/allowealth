import type { SeriesTone } from './view';

export const TONE_TOKEN: Record<SeriesTone, string> = {
  own: '--color-series-1',
  growth: '--color-series-2',
  balance: '--color-ink',
  baseline: '--color-ink-muted',
  target: '--color-ink',
  kept: '--color-ink-muted',
};

export const TONE_DASH: Record<SeriesTone, number[]> = {
  own: [],
  growth: [],
  balance: [],
  baseline: [2, 3],
  target: [8, 4],
  kept: [6, 4],
};

const line = 'mr-1.5 inline-block w-4 border-t-2 align-middle';
const square = 'mr-1.5 inline-block size-3 rounded-sm align-[-0.08em]';

export const TONE_SWATCH: Record<SeriesTone, string> = {
  own: `${square} bg-series-1`,
  growth: `${square} bg-series-2`,
  balance: `${line} border-ink`,
  baseline: `${line} border-dotted border-ink-muted`,
  target: `${line} border-dashed border-ink`,
  kept: `${line} border-dashed border-ink-muted`,
};
