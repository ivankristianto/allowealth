import { describe, expect, it } from 'bun:test';
import {
  accountHref,
  hrefWithQuery,
  hrefWithWayBack,
  queryFor,
  queryForMonth,
  wayBackQuery,
} from './way-back';

const backOf = (href: string) => new URL(href, 'http://localhost').searchParams;

describe('the way back to a menu page', () => {
  it('returns the list query a detail link was given', () => {
    const list = 'year=2026&month=10&user_id=u1&currency=IDR&currency=USD&type=cash';
    const closed = hrefWithWayBack('/accounts/closed', list);
    expect(wayBackQuery('/accounts', backOf(closed)).toString()).toBe(list);
  });

  it('keeps the detail page parameters of the same name apart', () => {
    const href = hrefWithWayBack('/budget/history?year=2025', 'year=2026&month=3');
    expect(backOf(href).get('year')).toBe('2025');
    expect(wayBackQuery('/budget', backOf(href)).toString()).toBe('year=2026&month=3');
  });

  it('adds nothing to a plain link', () => {
    expect(hrefWithWayBack('/accounts/closed', '')).toBe('/accounts/closed');
    expect(hrefWithQuery('/accounts', wayBackQuery('/accounts', new URLSearchParams()))).toBe(
      '/accounts'
    );
  });

  for (const outside of [
    'https://evil.example/',
    '//evil.example',
    '/transactions',
    'javascript:alert(1)',
    '../login?redirect=https://evil.example',
  ]) {
    it(`drops the address ${outside}`, () => {
      const query = wayBackQuery('/accounts', new URLSearchParams({ back: outside }));
      expect(hrefWithQuery('/accounts', query)).toBe('/accounts');
    });
  }

  it('keeps an address inside a value as text of that value', () => {
    const query = wayBackQuery(
      '/accounts',
      new URLSearchParams({ back: 'search=https://evil.example&_render=html' })
    );
    const url = new URL(hrefWithQuery('/accounts', query), 'http://localhost');
    expect(url.origin + url.pathname).toBe('http://localhost/accounts');
    expect([...url.searchParams]).toEqual([['search', 'https://evil.example']]);
  });
});

describe('queryForMonth', () => {
  it('replaces the month and keeps the filters', () => {
    const query = queryForMonth('/accounts', 'year=2026&month=10&user_id=u1', {
      year: 2026,
      month: 9,
      isCurrent: false,
    });
    expect(query.toString()).toBe('year=2026&month=9&user_id=u1');
  });

  it('leaves the current month out', () => {
    const query = queryForMonth('/budget', 'year=2026&month=10', {
      year: 2027,
      month: 1,
      isCurrent: true,
    });
    expect(query.toString()).toBe('');
  });
});

describe('accountHref', () => {
  it('opens the account in the month of the list and carries the filters', () => {
    const href = accountHref('a1', 'year=2026&month=10&user_id=u1');
    expect(href).toBe('/accounts/a1?year=2026&month=10&back=user_id%3Du1');
  });

  it('is the plain address for the plain list', () => {
    expect(accountHref('a1')).toBe('/accounts/a1');
  });
});

it('reads only the report selection on Reports', () => {
  expect(queryFor('/reports', 'range=yearly&period=2026&months=6').toString()).toBe(
    'range=yearly&period=2026'
  );
});
