import { expect, test } from 'bun:test';
import { activityHref, parseActivityView } from './filters';

const parse = (search: string) =>
  parseActivityView(new URL(`https://x.test/settings/activity${search}`));

test('a view survives its own link', () => {
  const view = { filter: 'access', tokenId: 'pat_1', before: { at: 1700000000000, id: 'a-_:1' } };

  expect(parse(new URL(activityHref(view as never), 'https://x.test').search)).toEqual(
    view as never
  );
});

test('falls back to the newest page of All on values it does not know', () => {
  expect(parse('?show=everything&before=1.x%27%20OR%201')).toEqual({
    filter: 'all',
    tokenId: null,
    before: null,
  });
});
