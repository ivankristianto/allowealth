import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('the diagnostics action is rendered in the page body', () => {
  const page = readFileSync('src/pages/admin/diagnostics.astro', 'utf8');
  expect(page).toMatch(/data-testid="diagnostics-page"[\s\S]*id="refresh-diagnostics"/);
  expect(page).not.toContain('slot="header"');
});

test('responsive admin ledgers keep table headers and native detail links', () => {
  for (const name of ['User', 'Workspace']) {
    const table = readFileSync(`src/components/organisms/Admin${name}Table.astro`, 'utf8');
    expect(table).toContain('<AdminLedger');
    expect(table).toContain('scope="col"');
    expect(table).toContain('<a');
    expect(table).not.toContain('data-href');
  }
});

test('admin filters submit native GET forms to browser-relative destinations', () => {
  for (const [file, path] of [
    ['users/index.astro', '/admin/users'],
    ['workspaces/index.astro', '/admin/workspaces'],
    ['audit-logs.astro', '/admin/audit-logs'],
  ]) {
    const page = readFileSync(`src/pages/admin/${file}`, 'utf8');
    expect(page).toContain(`<form method="GET" action="${path}" data-astro-reload`);
  }
  expect(readFileSync('src/pages/admin/audit-logs.astro', 'utf8')).toContain('name="action"');
});
