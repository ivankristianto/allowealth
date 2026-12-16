import { expect, it } from 'bun:test';

const builtApps = (process.env.CHECK_STATIC_BUILD ?? '').split(',');

if (builtApps.includes('apps/docs')) {
  const dist = new URL('../../apps/docs/dist/', import.meta.url);
  const guidePath = '/developers/database-migrations/';
  it('the built migration links lead to the SQLite guide', async () => {
    for (const [path, label] of [
      ['developers/database-management/', 'Database Migrations'],
      ['developers/setup-and-deployment/', 'Database Migrations'],
      ['reference/architecture/', 'SQLite migrations'],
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
}
