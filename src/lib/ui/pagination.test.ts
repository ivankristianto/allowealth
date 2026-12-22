import { describe, expect, it } from 'bun:test';
import { isSameList, pageForStep, pageFromUrl, pageHref, PAGINATION_STEPS } from './pagination';

const targets = (page: number, totalPages: number) =>
  PAGINATION_STEPS.map((step) => pageForStep(step, { page, totalPages }));

describe('pageForStep', () => {
  it('leads to both ends and both neighbours from a middle page', () => {
    expect(targets(3, 7)).toEqual([1, 2, 4, 7]);
  });

  it('goes nowhere back from the first page or forward from the last', () => {
    expect(targets(1, 7)).toEqual([null, null, 2, 7]);
    expect(targets(7, 7)).toEqual([1, 6, null, null]);
    expect(targets(1, 1)).toEqual([null, null, null, null]);
  });

  it('returns to the last real page from an address past the end', () => {
    expect(targets(99, 7)).toEqual([1, 7, null, null]);
  });
});

describe('page addresses', () => {
  const url = new URL(
    'https://app.test/transactions?type=income&month=11-2026&search=a%26b&page=3'
  );

  it('keeps every filter and changes only the page', () => {
    const last = new URL(pageHref(url, 7), url);
    expect(Object.fromEntries(last.searchParams)).toEqual({
      type: 'income',
      month: '11-2026',
      search: 'a&b',
      page: '7',
    });
    expect(new URL(pageHref(url, 1), url).searchParams.has('page')).toBe(false);
  });

  it('recognises pages of one list, whatever the parameter order', () => {
    const same = new URL('https://app.test/transactions?search=a%26b&month=11-2026&type=income');
    const other = new URL('https://app.test/transactions?type=expense&month=11-2026&search=a%26b');
    expect(isSameList(url, same)).toBe(true);
    expect(isSameList(url, other)).toBe(false);
    expect(isSameList(url, new URL(`/recurring${url.search}`, url))).toBe(false);
  });

  it('reads a missing or broken page as the first', () => {
    expect(pageFromUrl(url)).toBe(3);
    for (const query of ['', '?page=0', '?page=-2', '?page=abc']) {
      expect(pageFromUrl(new URL(`https://app.test/transactions${query}`))).toBe(1);
    }
  });
});
