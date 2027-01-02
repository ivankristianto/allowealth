import { expect, test } from 'bun:test';
import { maintenancePage } from './system-response';

test('maintenance responds in place with retry guidance and shared light and dark tokens', async () => {
  const response = maintenancePage();
  expect(response.status).toBe(503);
  expect(response.headers.get('Retry-After')).toBe('60');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(response.headers.has('Location')).toBe(false);
  const html = await response.text();
  expect(html).toContain('name="viewport"');
  expect(html).toContain('/scripts/theme-init.js');
  expect(html).toContain("[data-theme='dark']");
  expect(html).not.toContain('@theme static');
});
