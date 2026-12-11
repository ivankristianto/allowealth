import { describe, expect, it } from 'bun:test';
import { monthOptions, selectedMonthFrom } from './accounts-view.service';

const today = { year: 2026, month: 12 };

describe('selectedMonthFrom', () => {
  it('reads year and month, and treats this month as live', () => {
    expect(selectedMonthFrom(new URLSearchParams('year=2026&month=9'), today)).toEqual({
      year: 2026,
      month: 9,
      isCurrent: false,
    });
    expect(selectedMonthFrom(new URLSearchParams('year=2026&month=12'), today).isCurrent).toBe(
      true
    );
  });

  it('falls back to today for a missing or broken month', () => {
    for (const query of ['', 'year=2026', 'year=2026&month=13', 'year=x&month=1']) {
      expect(selectedMonthFrom(new URLSearchParams(query), today)).toEqual({
        ...today,
        isCurrent: true,
      });
    }
  });
});

describe('monthOptions', () => {
  it('lists months newest first and adds an older selected month', () => {
    const options = monthOptions(today, { year: 2020, month: 3 });
    expect(options[0].value).toBe('2026-12');
    expect(options.at(-1)?.value).toBe('2020-03');
    expect(options.filter((option) => option.value === '2020-03')).toHaveLength(1);
  });
});
