import { describe, expect, it } from 'bun:test';
import type {
  FireComparison,
  FireProjectionResponse,
  FireProjectionYear,
} from '@/lib/contracts/fire-analytics';
import {
  buildCompareReadout,
  buildCompareRows,
  compareAnnouncement,
  stopWorkValueText,
} from './compare-readout';

function projection(
  comparison: Partial<FireComparison> = {},
  {
    startAge = 40 as number | null,
    contribution = '100',
    currency = 'IDR' as FireProjectionResponse['currency'],
  } = {}
): FireProjectionResponse {
  const years: FireProjectionYear[] = ['9000', '10000', '11100', '12310'].map(
    (portfolio, index) => ({
      index,
      year: 2026 + index,
      age: startAge === null ? null : startAge + index,
      contribution: index === 0 ? '0' : contribution,
      portfolio,
      target_primary: '11000',
      target_conservative: '12571',
      gap_to_primary: String(Number(portfolio) - 11000),
    })
  );
  return {
    range: { start_date: '2025-07-01', end_date: '2026-06-30', months: 12 },
    as_of: '2026-07-10',
    currency,
    options: {
      real_return_pct: '10',
      deploy_excess_cash: false,
      redirect_rolloffs: false,
      annual_trim: '0',
    },
    starting_portfolio: '9000',
    target_multiples: { primary: '25', conservative: '28.6' },
    years,
    reaches_primary_index: 2,
    reaches_conservative_index: null,
    comparison: {
      stop_work_index: 2,
      part_time_income: '10',
      withdrawal: 'primary',
      keep_saving: { index: 2, needed: '11000' },
      stop_saving: { index: 1, needed: '11000', portfolio: ['10000', '11000'] },
      part_time: { index: 0, needed: '8000', portfolio: ['9000', '9580', '10218', '10920'] },
      ...comparison,
    },
  };
}

const lines = (response: FireProjectionResponse) =>
  buildCompareReadout(response).map(({ when, detail }) => [when, detail]);

describe('buildCompareReadout', () => {
  it('gives an age and one sentence for each option', () => {
    expect(lines(projection())).toEqual([
      ['Age 42', 'Stop work in 2028. You need Rp11.000.'],
      [
        'Age 41',
        'From 2027, work only to pay the bills. Your Rp10.000 grows by itself until you stop work at 42.',
      ],
      ['Today', 'From today, part-time pay covers some bills. Your Rp9.000 covers the rest.'],
    ]);
    expect(compareAnnouncement(buildCompareReadout(projection()))).toBe(
      'Keep saving: Age 42. Stop saving early: Age 41. Go part-time: Today.'
    );
  });

  it('counts years from now without a birth year, in the report currency', () => {
    expect(lines(projection({}, { startAge: null, currency: 'USD' }))).toEqual([
      ['In 2 years', 'Stop work in 2028. You need $11,000.'],
      [
        'In 1 year',
        'From 2027, work only to pay the bills. Your $10,000 grows by itself until you stop work in 2028.',
      ],
      ['Today', 'From today, part-time pay covers some bills. Your $9,000 covers the rest.'],
    ]);
  });

  it('names the stop-work control value as an age or as years from now', () => {
    expect(stopWorkValueText('age', 55)).toBe('Age 55');
    expect(stopWorkValueText('years', 1)).toBe('In 1 year');
  });

  it('says when an option is out of reach', () => {
    const unreached = {
      keep_saving: { index: null, needed: '11000' },
      stop_saving: { index: null, needed: '11000', portfolio: [] },
      part_time: { index: null, needed: '8000', portfolio: [] },
    };

    expect(lines(projection(unreached))).toEqual([
      ['Not by age 43', 'You need Rp11.000.'],
      ['Not by age 42', "Your money can't reach Rp11.000 by then."],
      ['Not by age 43', 'You need Rp8.000.'],
    ]);
    expect(lines(projection(unreached, { startAge: null, contribution: '-5' }))[0]).toEqual([
      'Not by 2029',
      'You need Rp11.000, but nothing is being added now.',
    ]);
  });

  it('words the cases with nothing left to wait for', () => {
    const details = buildCompareReadout(
      projection({
        keep_saving: { index: 0, needed: '8000' },
        stop_saving: { index: 2, needed: '11000', portfolio: ['11100'] },
        part_time: { index: 0, needed: '0', portfolio: ['9000'] },
      })
    ).map((option) => option.detail);

    expect(details).toEqual([
      'Your Rp9.000 already covers the Rp8.000 you need.',
      'You need to keep saving until you stop work at 42.',
      'From today, part-time pay covers all the bills.',
    ]);
  });
});

describe('buildCompareRows', () => {
  it('follows the shared path until each option starts', () => {
    const rows = buildCompareRows(
      projection({ part_time: { index: null, needed: '8000', portfolio: [] } })
    );

    expect(rows.map((row) => row.keepSaving)).toEqual([
      'Rp9.000',
      'Rp10.000',
      'Rp11.100',
      'Work stopped',
    ]);
    expect(rows.map((row) => row.stopSaving)).toEqual([
      'Rp9.000',
      'Rp10.000',
      'Rp11.000',
      'Work stopped',
    ]);
    expect(rows[0]).toMatchObject({
      when: '40 (2026)',
      partTime: 'Not reached',
      enough: 'Rp11.000',
    });
  });
});
