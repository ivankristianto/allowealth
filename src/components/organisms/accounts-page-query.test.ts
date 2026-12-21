import { describe, expect, it } from 'bun:test';
import { pageQueryFor, requestQueryFor } from './accounts-page-query';

describe('pageQueryFor', () => {
  it('sets a past month and keeps the other filters', () => {
    const next = pageQueryFor('2026-09', new URLSearchParams('user_id=u1'), '2026-12');
    expect(next.toString()).toBe('user_id=u1&year=2026&month=9');
  });

  it('drops year and month for the current month, so balances are live', () => {
    const next = pageQueryFor(
      '2026-12',
      new URLSearchParams('year=2026&month=9&user_id=u1'),
      '2026-12'
    );
    expect(next.toString()).toBe('user_id=u1');
  });
});

describe('requestQueryFor', () => {
  it('moves the page currency filter out of the way of the island currency', () => {
    expect(requestQueryFor(new URLSearchParams('currency=USD&year=2026')).toString()).toBe(
      'year=2026&account_currency=USD'
    );
    expect(requestQueryFor(new URLSearchParams('year=2026')).toString()).toBe('year=2026');
    expect(
      requestQueryFor(new URLSearchParams('currency=USD&currency=IDR')).getAll('account_currency')
    ).toEqual(['USD', 'IDR']);
  });
});
