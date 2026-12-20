import { describe, expect, test } from 'bun:test';
import type { ScheduleCell } from '@/lib/contracts/schedule';
import {
  cellLabel,
  formatDay,
  formatForeignAmount,
  formatGridAmount,
  formatPlainAmount,
  gridWidths,
  longMonth,
  ribbonHeights,
  scheduleHref,
  selectedMonth,
  shortDay,
  shortMonth,
  type ScheduleViewState,
} from './view';

const STATE: ScheduleViewState = {
  path: '/schedule',
  year: 2026,
  owner: null,
  exact: false,
  month: '2026-04',
};
const HOLDING = { name: 'Gov Bond A', owner_name: 'Ayu', currency: 'IDR' as const };
const cell = (patch: Partial<ScheduleCell>): ScheduleCell => ({
  month: '2026-04',
  held: true,
  matures: false,
  basis: 'empty',
  amount: null,
  converted: null,
  expected: null,
  computed: null,
  override: null,
  fx_rate: null,
  payment_dates: [],
  estimated_date: null,
  estimated_date_source: null,
  ...patch,
});

describe('schedule view helpers', () => {
  test('month and day labels use one form', () => {
    expect(shortMonth('2026-04')).toBe('Apr');
    expect(longMonth('2026-04')).toBe('April 2026');
    expect(formatDay('2026-04-05')).toBe('5 Apr 2026');
    expect(shortDay('2026-04-05')).toBe('5 Apr');
  });

  test('links keep the state and drop the month when the year changes', () => {
    expect(scheduleHref(STATE)).toBe('/schedule?year=2026&m=2026-04');
    expect(scheduleHref({ ...STATE, exact: true })).toBe('/schedule?year=2026&m=2026-04');
    expect(scheduleHref(STATE, { owner: 'u1', exact: true })).toBe(
      '/schedule?year=2026&owner=u1&amounts=exact&m=2026-04'
    );
    expect(scheduleHref(STATE, { exact: false })).toBe(
      '/schedule?year=2026&amounts=thousands&m=2026-04'
    );
    expect(scheduleHref(STATE, { year: 2027 })).toBe('/schedule?year=2027');
    expect(scheduleHref(STATE, { month: '2026-05' })).toBe('/schedule?year=2026&m=2026-05');
  });

  test('the phone opens on the requested month, else the current one, else January', () => {
    const months = ['2026-01', '2026-02', '2026-03'];
    expect(selectedMonth('2026-02', months, '2026-03')).toBe('2026-02');
    expect(selectedMonth('2025-02', months, '2026-03')).toBe('2026-03');
    expect(selectedMonth(null, months, '2027-06')).toBe('2026-01');
  });

  test('grid amounts are exact digits without a symbol, or thousands on request', () => {
    expect(formatGridAmount('16500000', 'IDR', false)).toBe('16.500');
    expect(formatGridAmount('16500499', 'IDR', false)).toBe('16.500');
    expect(formatGridAmount('16500000', 'IDR', true)).toBe('16.500.000');
    expect(formatPlainAmount('960.5', 'USD')).toBe('960.50');
    expect(formatForeignAmount('687.88', 'USD', false)).toBe('$688');
    expect(formatForeignAmount('687.88', 'USD', true)).toBe('$687.88');
  });

  test('cell labels say the state in words', () => {
    expect(cellLabel(HOLDING, cell({ held: false }))).toBe('Gov Bond A, Ayu, April 2026: not held');
    expect(cellLabel(HOLDING, cell({ matures: true }))).toBe(
      'Gov Bond A, Ayu, April 2026: no payment, matures this month'
    );
    expect(cellLabel(HOLDING, cell({ basis: 'received', amount: '16500000' }))).toBe(
      'Gov Bond A, Ayu, April 2026: Rp16.500.000 received'
    );
    expect(
      cellLabel(
        HOLDING,
        cell({ basis: 'scheduled', amount: '2100000', estimated_date: '2026-04-12' })
      )
    ).toBe('Gov Bond A, Ayu, April 2026: Rp2.100.000 scheduled, estimated 12 Apr 2026');
    expect(cellLabel(HOLDING, cell({ basis: 'missed', amount: '0', expected: '2100000' }))).toBe(
      'Gov Bond A, Ayu, April 2026: expected Rp2.100.000, nothing received'
    );
  });

  test('ribbon bars scale to the largest month and keep small months visible', () => {
    const months = ['100', '1', '0', ...Array(9).fill('50')];
    expect(ribbonHeights({ months, total: '0' }).slice(0, 4)).toEqual([100, 8, 0, 50]);
  });

  test('grid widths follow the longest figure, with a floor for ordinary amounts', () => {
    const usual = gridWidths(['3.150.000'], ['25.640.880'], true);
    const long = gridWidths(['1.650.416.000'], ['3.310.871.691'], true);
    expect(usual.tableMinRem).toBeCloseTo(11.5 + 12 * (10 * 0.4875 + 0.75) + 11 * 0.4875 + 1.5);
    expect(long.tableMinRem).toBeGreaterThan(usual.tableMinRem + 12 * 3 * 0.5);
    expect(long.yearRem).toBeGreaterThan(usual.yearRem);
    // Six-digit thousands must still fit the 926px card of a 1280px window
    expect(gridWidths(['25.858'], ['153.209'], false).tableMinRem * 16).toBeLessThan(926);
  });
});
