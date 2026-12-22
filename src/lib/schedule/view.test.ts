import { describe, expect, test } from 'bun:test';
import type { ScheduleCell } from '@/lib/contracts/schedule';
import {
  cellLabel,
  formatDay,
  formatForeignAmount,
  formatGridAmount,
  formatPlainAmount,
  gridWidths,
  monthPhase,
  ownerControl,
  ownerFirstName,
  unmatchedLabel,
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
  received_date: null,
  unmatched_receipts: 0,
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
        cell({ basis: 'received', amount: '2100000', received_date: '2026-04-09' })
      )
    ).toBe('Gov Bond A, Ayu, April 2026: Rp2.100.000 received 9 Apr 2026');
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

  test('two short first names stay as buttons; longer, repeated or more names use a menu', () => {
    const owners = (...names: string[]) => names.map((name) => ({ name }));
    expect(ownerControl([])).toBe('none');
    expect(ownerControl(owners('Ayu'))).toBe('none');
    expect(ownerControl(owners('Ayu', 'Budi Fixture'))).toBe('buttons');
    expect(ownerControl(owners('Daniel', 'Sarah'))).toBe('buttons');
    expect(ownerControl(owners('Alexandria', 'Bartholomew'))).toBe('menu');
    expect(ownerControl(owners('Ayu One', 'Ayu Two'))).toBe('menu');
    expect(ownerControl(owners('Ayu', 'Budi', 'Cici'))).toBe('menu');
    expect(ownerFirstName('  Budi  Fixture ')).toBe('Budi');
  });

  test('ribbon bars scale to the largest month and keep small months visible', () => {
    const months = ['100', '1', '0', ...Array(9).fill('50')];
    expect(ribbonHeights({ months, total: '0' }).slice(0, 4)).toEqual([100, 8, 0, 50]);
  });

  test('grid widths follow the longest figure, padding included, with a floor for ordinary amounts', () => {
    const usual = gridWidths(['3.275.000'], ['24.816.550'], true);
    const long = gridWidths(['1.480.326.000'], ['3.205.117.460'], true);
    // Ten characters, 1rem of cell padding and a pixel of border per month
    expect(usual.monthsRem).toBeCloseTo(12 * (10 * 0.4875 + 1 + 0.0625));
    expect(usual.yearRem).toBeCloseTo(11 * 0.4875 + 1.5 + 0.0625);
    expect(long.monthsRem).toBeCloseTo(12 * (13 * 0.4875 + 1 + 0.0625));
    expect(long.yearRem).toBeGreaterThan(usual.yearRem);
    // Six-digit thousands beside the 11.5rem name column must fit the 926px card of a 1280px window
    const thousands = gridWidths(['24.731'], ['148.602'], false);
    expect((11.5 + thousands.monthsRem + thousands.yearRem) * 16).toBeLessThan(926);
    // An 11-digit total in thousands needs its own width whatever the name column is
    expect(gridWidths(['24.816.550.300'], ['24.816.550.300'], false).monthsRem).toBeCloseTo(
      12 * (14 * 0.4875 + 0.5 + 0.0625)
    );
  });

  test('a cell with a link that no longer counts says so', () => {
    expect(unmatchedLabel(0)).toBe('');
    expect(
      cellLabel(HOLDING, cell({ basis: 'missed', amount: '0', unmatched_receipts: 1 }))
    ).toContain('1 linked transaction no longer counts');
    expect(cellLabel(HOLDING, cell({ unmatched_receipts: 2 }))).toContain(
      '2 linked transactions no longer count'
    );
  });

  test('a month is a record, a past month before the records, or still open', () => {
    expect(monthPhase({ closed: true, before_records: false })).toBe('received');
    expect(monthPhase({ closed: false, before_records: true })).toBe('before_records');
    expect(monthPhase({ closed: false })).toBe('scheduled');
  });

  test('an open month reads as received once its payments have all arrived', () => {
    expect(monthPhase({ closed: false, before_records: false, receipts: 'all' })).toBe('received');
    expect(monthPhase({ closed: false, before_records: false, receipts: 'some' })).toBe(
      'partly_received'
    );
    expect(monthPhase({ closed: false, before_records: false, receipts: 'none' })).toBe(
      'scheduled'
    );
  });
});
