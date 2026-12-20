/**
 * One marker and tint per category on the schedule pages: a series colour from the design
 * tokens paired with a shape, so the mapping does not rest on colour alone.
 */
import type { InstrumentGroup } from '@/lib/constants/schedule';

type Shape = 'square' | 'circle' | 'diamond' | 'bar' | 'dash' | 'ring';

export interface CategoryMark {
  /** Marker fill or outline. */
  swatch: string;
  shape: Shape;
  /** Background of the category's rows; the plain surface when it has no colour of its own. */
  row: string;
  /** Background of its group header, one step stronger than the rows. */
  header: string;
}

// Class names are spelled out so Tailwind finds them
const SERIES = {
  blue: { swatch: 'bg-series-1', row: 'bg-series-1-surface', header: 'bg-series-1-surface-strong' },
  violet: {
    swatch: 'bg-series-2',
    row: 'bg-series-2-surface',
    header: 'bg-series-2-surface-strong',
  },
  slate: {
    swatch: 'bg-series-3',
    row: 'bg-series-3-surface',
    header: 'bg-series-3-surface-strong',
  },
  plum: { swatch: 'bg-series-4', row: 'bg-series-4-surface', header: 'bg-series-4-surface-strong' },
  olive: {
    swatch: 'bg-series-5',
    row: 'bg-series-5-surface',
    header: 'bg-series-5-surface-strong',
  },
} as const;

const PLAIN = { row: 'bg-surface', header: 'bg-surface' } as const;

export const INSTRUMENT_MARKS: Record<InstrumentGroup, CategoryMark> = {
  government_bond: { ...SERIES.blue, shape: 'square' },
  corporate_bond: { ...SERIES.violet, shape: 'circle' },
  time_deposit: { ...SERIES.slate, shape: 'diamond' },
};

const DIVIDEND_MARK: CategoryMark = { ...SERIES.plum, shape: 'bar' };
const INTEREST_MARK: CategoryMark = { ...SERIES.olive, shape: 'dash' };
const OTHER_PASSIVE_MARK: CategoryMark = { swatch: 'bg-ink-muted', shape: 'bar', ...PLAIN };

/**
 * Marker of an "other passive income" row. Income categories are the user's own, so the two
 * coloured ones are recognised by name; any other category stays neutral.
 */
export function passiveMark(categoryName: string): CategoryMark {
  if (/dividen/i.test(categoryName)) return DIVIDEND_MARK;
  if (/interest|bunga|coupon|kupon/i.test(categoryName)) return INTEREST_MARK;
  return OTHER_PASSIVE_MARK;
}

/** Sales and take-profit sit outside passive coverage: a hollow marker and no tint. */
export const GAIN_MARK: CategoryMark = {
  swatch: 'border-2 border-ink-muted',
  shape: 'ring',
  ...PLAIN,
};

export const EXPENSE_MARKS: Record<'installment' | 'bill', CategoryMark> = {
  installment: { ...SERIES.blue, shape: 'square' },
  bill: { ...SERIES.olive, shape: 'circle' },
};

const SHAPE_CLASSES: Record<Shape, string> = {
  square: 'size-2.5 rounded-xs',
  circle: 'size-2.5 rounded-full',
  diamond: 'size-2 rotate-45',
  bar: 'h-3 w-1.5 rounded-xs',
  dash: 'h-1.5 w-3 rounded-xs',
  ring: 'size-2.5 rounded-full',
};

/** Classes for the marker element. */
export function markClasses(mark: CategoryMark): string {
  return `inline-block shrink-0 ${SHAPE_CLASSES[mark.shape]} ${mark.swatch}`;
}
