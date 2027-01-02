import { expect, it } from 'bun:test';
import { existsSync, statSync } from 'node:fs';
import { DEMO_ADMIN } from '@/db/seed/config';

const MAX_SCREENSHOT_BYTES = 100 * 1024;

it('docs screenshots are WebP files within the size limit', async () => {
  const folder = new URL('../../apps/docs/src/assets/screenshots/', import.meta.url);
  const files = [...new Bun.Glob('**/*').scanSync(Bun.fileURLToPath(folder))];
  expect(files.length).toBeGreaterThan(0);

  const problems: string[] = [];
  for (const file of files) {
    const picture = Bun.file(new URL(file, folder));
    const signature = await picture.slice(8, 12).text();
    if (!file.endsWith('.webp') || signature !== 'WEBP') problems.push(`${file}: not WebP`);
    if (picture.size > MAX_SCREENSHOT_BYTES) problems.push(`${file}: over 100 KB`);
  }
  expect(problems).toEqual([]);
});

const builtApps = (process.env.CHECK_STATIC_BUILD ?? '').split(',');

if (builtApps.includes('apps/docs')) {
  const dist = new URL('../../apps/docs/dist/', import.meta.url);
  const guidePath = '/developers/database-migrations/';
  it('the built migration links lead to the SQLite guide', async () => {
    for (const [path, label] of [
      ['developers/database-management/', 'Database migrations'],
      ['developers/setup-and-deployment/', 'Database migrations'],
      ['developers/feature-workflow/', 'SQLite migrations'],
    ]) {
      const html = await Bun.file(new URL(`${path}index.html`, dist)).text();
      expect(html).toContain(`<a href="${guidePath}">${label}</a>`);
    }

    const guide = await Bun.file(new URL(`.${guidePath}index.html`, dist)).text();
    expect(guide).toContain('bun run db:generate');
    expect(guide).toContain('bun run db:migrate');
    expect(guide).toContain('id="migrate-a-deployed-database"');

    const deployment = await Bun.file(new URL('admins/deployment-guide/index.html', dist)).text();
    expect(deployment).toContain(
      `<a href="${guidePath}#migrate-a-deployed-database">SQLite migrations</a>`
    );
  });

  it('the built Pages redirects preserve links to the former migration URL', async () => {
    const redirects = await Bun.file(new URL('_redirects', dist)).text();
    expect(redirects.split('\n')).toContain(`/architecture/database-migrations ${guidePath} 301`);
    expect(redirects.split('\n')).toContain(`/architecture/database-migrations/ ${guidePath} 301`);
  });

  it('every internal link in the built docs leads to a page and a heading that exist', async () => {
    const origin = 'https://docs.allowealth.io';
    const pages = new Map<string, string>();
    for (const file of new Bun.Glob('**/*.html').scanSync(Bun.fileURLToPath(dist))) {
      const path = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
      pages.set(path, await Bun.file(new URL(file, dist)).text());
    }

    const broken: string[] = [];
    for (const [path, html] of pages) {
      for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"]+)"/g)) {
        const target = new URL(href, `${origin}${path}`);
        if (target.origin !== origin) continue;
        const page = pages.get(target.pathname) ?? pages.get(`${target.pathname}/`);
        const isAsset =
          !page &&
          statSync(new URL(`.${target.pathname}`, dist), { throwIfNoEntry: false })?.isFile();
        const anchor = decodeURIComponent(target.hash.slice(1));
        const isAnchorMissing = page && anchor && !page.includes(`id="${anchor}"`);
        if ((!page && !isAsset) || isAnchorMissing) broken.push(`${path} -> ${href}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('every screenshot in the built docs is 780x1600 with a hashed address and alt text', async () => {
    const pictures: string[] = [];
    for (const file of new Bun.Glob('**/*.html').scanSync(Bun.fileURLToPath(dist))) {
      const html = await Bun.file(new URL(file, dist)).text();
      for (const [, tag] of html.matchAll(/<figure class="aw-screen">\s*(<img[^>]+>)/g)) {
        pictures.push(tag);
      }
    }
    expect(pictures.length).toBeGreaterThan(0);
    for (const tag of pictures) {
      expect(tag).toMatch(/src="\/_astro\/[\w-]+\.[\w-]+\.webp"/);
      expect(tag).toContain('width="780" height="1600"');
      expect(tag).toMatch(/alt="[^"]+"/);
    }
  });

  it('numbered steps stay separate list items', async () => {
    const collapsed: string[] = [];
    for (const file of new Bun.Glob('**/*.html').scanSync(Bun.fileURLToPath(dist))) {
      const html = await Bun.file(new URL(file, dist)).text();
      const items = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, item]) => item);
      if (items.some((item) => /\s2\. /.test(item))) collapsed.push(file);
    }
    expect(collapsed).toEqual([]);
  });

  it('former guide addresses redirect to a page that exists', async () => {
    const redirects = await Bun.file(new URL('_redirects', dist)).text();
    const rules = redirects
      .trim()
      .split('\n')
      .map((line) => line.split(' '));
    for (const from of [
      '/end-users',
      '/end-users/daily-workflow',
      '/end-users/offline-copy',
      '/core-concepts',
      '/admins/onboarding',
      '/reference/architecture',
      '/reference/cli',
    ]) {
      expect(rules.map(([source]) => source)).toContain(from);
      expect(rules.map(([source]) => source)).toContain(`${from}/`);
    }
    for (const [, to] of rules) {
      expect(existsSync(new URL(`.${to}index.html`, dist))).toBe(true);
    }
  });

  it('every menu entry has the name of the page it opens', async () => {
    const home = await Bun.file(new URL('index.html', dist)).text();
    const menu = home.slice(home.indexOf('id="starlight__sidebar"'), home.indexOf('<main'));
    const entries = [...menu.matchAll(/<a href="(\/[^"]*)"[^>]*>\s*<span[^>]*>([^<]+)<\/span>/g)];
    expect(entries.length).toBeGreaterThan(0);
    for (const [, href, label] of entries) {
      const page = await Bun.file(new URL(`.${href}index.html`, dist)).text();
      expect(page.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1]).toBe(label);
    }
  });

  it('addresses used by the app, the changelog and the repository still lead to a heading', async () => {
    for (const [path, anchors] of [
      [
        'self-host/',
        [
          'upgrading-from-a-version-before-100',
          'backups-before-an-update',
          'operational-events-opentelemetry',
        ],
      ],
      ['self-host-details/', ['go-back-to-the-version-before']],
    ] as const) {
      const html = await Bun.file(new URL(`${path}index.html`, dist)).text();
      for (const anchor of anchors) expect(html).toContain(`id="${anchor}"`);
    }
  });

  it('the local setup guide shows the seeded demo sign-in', async () => {
    const html = await Bun.file(new URL('getting-started/index.html', dist)).text();
    expect(html).toContain(DEMO_ADMIN.email);
    expect(html).toContain(DEMO_ADMIN.password);
  });
}
