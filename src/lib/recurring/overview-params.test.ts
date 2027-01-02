import { describe, expect, it } from 'bun:test';
import {
  formatRecurringMonthLabel,
  parseRecurringOverviewParams,
  writeRecurringOverviewParams,
} from './overview-params';

const parse = (query: string) =>
  parseRecurringOverviewParams(new URLSearchParams(query), '2026-12');

describe('parseRecurringOverviewParams', () => {
  it('falls back to the current month and the defaults', () => {
    expect(parse('')).toEqual({
      view: 'list',
      month: '2026-12',
      type: 'income',
      search: '',
      page: 1,
      pending: 'all',
      showCancelled: false,
    });
  });

  it('reads every control', () => {
    expect(
      parse(
        'view=calendar&month=2026-03&type=income&search=%20rent%20&page=3&pending=expense&cancelled=show'
      )
    ).toEqual({
      view: 'calendar',
      month: '2026-03',
      type: 'income',
      search: 'rent',
      page: 3,
      pending: 'expense',
      showCancelled: true,
    });
  });

  it('rejects malformed values', () => {
    expect(parse('view=grid&month=2026-13&type=transfer&page=0&pending=x&cancelled=1')).toEqual(
      parse('')
    );
    expect(parse('month=03-2026&page=-2').month).toBe('2026-12');
    expect(parse('page=abc').page).toBe(1);
  });

  it('opens each view from the URL', () => {
    expect(parse('view=list').view).toBe('list');
    expect(parse('view=calendar').view).toBe('calendar');
    expect(parse('view=templates').view).toBe('templates');
  });

  it('opens the template list on Income, including old links that ask for all', () => {
    expect(parse('').type).toBe('income');
    expect(parse('type=all').type).toBe('income');
    expect(parse('type=expense').type).toBe('expense');
    expect(parse('type=all&pending=all').pending).toBe('all');
  });
});

describe('writeRecurringOverviewParams', () => {
  it('leaves defaults out so a plain page keeps a short URL', () => {
    expect(writeRecurringOverviewParams(new URLSearchParams(), parse('')).toString()).toBe(
      'view=list&month=2026-12'
    );
  });

  it('round-trips every control', () => {
    const query =
      'view=calendar&month=2026-03&type=income&search=rent&page=3&pending=expense&cancelled=show';
    const written = writeRecurringOverviewParams(new URLSearchParams(), parse(query));
    expect(parse(written.toString())).toEqual(parse(query));
  });

  it('removes a control that went back to its default and keeps unrelated params', () => {
    const params = new URLSearchParams('type=expense&page=2&convert=1');
    writeRecurringOverviewParams(params, parse(''));
    expect(params.has('type')).toBe(false);
    expect(params.has('page')).toBe(false);
    expect(params.get('convert')).toBe('1');
  });
});

describe('formatRecurringMonthLabel', () => {
  it('names the month and year', () => {
    expect(formatRecurringMonthLabel('2026-03')).toBe('March 2026');
  });
});
