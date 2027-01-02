import { describe, expect, it } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import { ADMIN_MENU, USER_MENU } from '@/components/layouts/nav-menu';

const PAGES = 'src/pages';
const SIGNED_IN_LAYOUT = /<(ProtectedLayout|AdminLayout|SettingsLayout|SettingsSectionPage)\b/;
const MENU_PAGES = new Set<string>([
  ...USER_MENU.flatMap(({ items }) => items.map(({ href }) => href)),
  ...ADMIN_MENU.map(({ href }) => href),
]);
const VIEWS_OF_A_MENU_PAGE = ['/recurring/forecast', '/schedule/expenses'];
const STEPS_WITHOUT_A_PARENT = ['/oauth/authorize', '/oauth/display-token', '/onboarding'];
const WITHOUT_WAY_BACK = new Set([
  ...MENU_PAGES,
  ...VIEWS_OF_A_MENU_PAGE,
  ...STEPS_WITHOUT_A_PARENT,
]);

const read = (path: string) => Bun.file(path).text();
const templateOf = (source: string) => source.slice(source.indexOf('\n---', 3) + 4);
const routeOf = (file: string) => `/${file.replace(/(\/?index)?\.astro$/, '')}`;
const hasWayBack = (template: string) => /\sbackLink=\{/.test(template);

const pages = await Promise.all(
  [...new Glob('**/*.astro').scanSync(PAGES)].map(async (file) => ({
    route: routeOf(file),
    template: templateOf(await read(join(PAGES, file))),
  }))
);
const signedIn = pages.filter(({ template }) => SIGNED_IN_LAYOUT.test(template));
const routes = new Set(signedIn.map(({ route }) => route));

describe('the way back in the header', () => {
  it('finds every page the exceptions name', () => {
    expect([...WITHOUT_WAY_BACK].filter((route) => !routes.has(route))).toEqual([]);
  });

  it('is on the shell that every settings section uses', async () => {
    const shell = await read('src/components/organisms/settings/SettingsSectionPage.astro');
    expect(hasWayBack(templateOf(shell))).toBe(true);
  });

  for (const { route, template } of signedIn) {
    const expected = !WITHOUT_WAY_BACK.has(route);
    it(`is ${expected ? 'present' : 'absent'} on ${route}`, () => {
      expect(hasWayBack(template) || template.includes('<SettingsSectionPage')).toBe(expected);
    });
  }
});
