import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { colors } from '@/lib/tokens';

test('install artwork matches its advertised sizes and manifest theme', () => {
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
  expect(manifest).toMatchObject({
    id: '/',
    name: 'Allowealth',
    short_name: 'Allowealth',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: colors.accent,
    background_color: '#ffffff',
  });

  const iconSizes = manifest.icons.map(
    (icon: { purpose: string; sizes: string }) => `${icon.purpose} ${icon.sizes}`
  );
  expect(iconSizes).toContain('any 192x192');
  expect(iconSizes).toContain('any 512x512');
  expect(iconSizes).toContain('maskable 512x512');

  const startup = [...new Bun.Glob('pwa/launch-*.png').scanSync('public')];
  expect(startup.length).toBeGreaterThan(0);
  for (const { src, sizes } of [
    ...manifest.icons,
    { src: '/pwa/apple-touch-icon.png', sizes: '180x180' },
    ...startup.map((src) => ({ src: `/${src}`, sizes: src.match(/\d+x\d+/)?.[0] })),
  ]) {
    const png = readFileSync(`public${src}`);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
  }
});

test('one launch picture matches each iPhone without asking for its height', () => {
  const metadata = readFileSync('src/components/atoms/AppInstallMetadata.astro', 'utf8');
  expect(metadata).not.toContain('(device-height');
  const screens = [...metadata.matchAll(/\[(\d+), \d+, (\d)\]/g)].map(
    ([, width, scale]) => `${width}@${scale}`
  );
  expect(screens.length).toBeGreaterThan(0);
  expect(new Set(screens).size).toBe(screens.length);
});
