/**
 * One marker per income category on the schedule pages: a colour from the app's category
 * palette paired with a shape, so the mapping does not rest on colour alone.
 */
import type { InstrumentGroup } from '@/lib/constants/schedule';

export interface CategoryMark {
  /** Fill or outline classes from the theme tokens. */
  swatch: string;
  shape: 'square' | 'circle' | 'diamond' | 'bar' | 'ring';
}

export const INSTRUMENT_MARKS: Record<InstrumentGroup, CategoryMark> = {
  government_bond: { swatch: 'bg-info', shape: 'square' },
  corporate_bond: { swatch: 'bg-primary', shape: 'circle' },
  time_deposit: { swatch: 'bg-ink-muted', shape: 'diamond' },
};

// Passive income outside the schedule, by row order: the first two are told apart by hue
const PASSIVE_MARKS: readonly CategoryMark[] = [
  { swatch: 'bg-warning', shape: 'bar' },
  { swatch: 'bg-danger', shape: 'bar' },
  { swatch: 'bg-primary/60', shape: 'bar' },
];

/** Marker of the nth "other passive income" row; rows past the palette share its last entry. */
export function passiveMark(index: number): CategoryMark {
  return PASSIVE_MARKS[Math.min(index, PASSIVE_MARKS.length - 1)]!;
}

/** Sales and take-profit sit outside passive coverage, so their marker is hollow. */
export const GAIN_MARK: CategoryMark = { swatch: 'border-2 border-ink-muted', shape: 'ring' };

export const EXPENSE_MARKS: Record<'installment' | 'bill', CategoryMark> = {
  installment: { swatch: 'bg-primary', shape: 'square' },
  bill: { swatch: 'bg-ink-muted', shape: 'circle' },
};

const SHAPE_CLASSES: Record<CategoryMark['shape'], string> = {
  square: 'size-2.5 rounded-xs',
  circle: 'size-2.5 rounded-full',
  diamond: 'size-2 rotate-45',
  bar: 'h-3 w-1.5 rounded-xs',
  ring: 'size-2.5 rounded-full',
};

/** Classes for the marker element. */
export function markClasses(mark: CategoryMark): string {
  return `inline-block shrink-0 ${SHAPE_CLASSES[mark.shape]} ${mark.swatch}`;
}
