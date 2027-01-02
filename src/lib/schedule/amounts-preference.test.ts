import { describe, expect, test } from 'bun:test';
import type { AstroCookies } from 'astro';
import { resolveExactAmounts } from './amounts-preference';

function cookieJar(initial?: string) {
  const state = { value: initial, writes: 0 };
  const cookies = {
    get: () => (state.value === undefined ? undefined : { value: state.value }),
    set: (_name: string, value: string) => {
      state.value = value;
      state.writes += 1;
    },
  } as unknown as AstroCookies;
  return { cookies, state };
}

const query = (text = '') => new URLSearchParams(text);

describe('resolveExactAmounts', () => {
  test('exact is the fallback when nothing was chosen', () => {
    const { cookies, state } = cookieJar();
    expect(resolveExactAmounts(query(), cookies)).toBe(true);
    expect(resolveExactAmounts(query('amounts=compact'), cookies)).toBe(true);
    expect(state.writes).toBe(0);
  });

  test('a choice in the URL is remembered for later visits', () => {
    const { cookies, state } = cookieJar();
    expect(resolveExactAmounts(query('amounts=thousands'), cookies)).toBe(false);
    expect(state.value).toBe('thousands');
    expect(resolveExactAmounts(query(), cookies)).toBe(false);
    expect(resolveExactAmounts(query('amounts=exact'), cookies)).toBe(true);
    expect(resolveExactAmounts(query(), cookies)).toBe(true);
    expect(state.writes).toBe(2);
  });

  test('the same choice again does not rewrite the cookie', () => {
    const { cookies, state } = cookieJar('thousands');
    expect(resolveExactAmounts(query('amounts=thousands'), cookies)).toBe(false);
    expect(state.writes).toBe(0);
  });
});
