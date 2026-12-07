/**
 * In demo mode the server refuses account, sign-in and member changes
 * (src/lib/auth/request-guard.ts, tested in auth-request-guard.test.ts). The UI must say
 * so instead of offering forms that fail. Bun can't render .astro files, so this checks
 * that each surface reads the flag and carries its notice, without pinning expressions.
 */
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');

const PAGES_READING_THE_FLAG = [
  'src/pages/settings/members.astro',
  'src/pages/settings/profile.astro',
  'src/pages/settings/security.astro',
  'src/pages/settings/apps.astro',
  'src/components/atoms/DemoBanner.astro',
];

const SURFACES_WITH_A_NOTICE: Array<[file: string, notice: string]> = [
  ['src/components/organisms/settings/SettingsMembersPanel.astro', 'disabled in demo mode'],
  ['src/components/organisms/ManageAccountForms.astro', 'disabled in demo mode'],
  ['src/pages/settings/security.astro', 'disabled in demo mode'],
  ['src/components/molecules/SecurityPasskeysCard.astro', 'Disabled in demo'],
];

describe('demo mode in the UI', () => {
  for (const file of PAGES_READING_THE_FLAG) {
    it(`${file} reads the demo flag at render time`, () => {
      expect(read(file)).toMatch(/isDemoMode\(\)/);
    });
  }

  for (const [file, notice] of SURFACES_WITH_A_NOTICE) {
    it(`${file} branches on demoMode and shows a notice`, () => {
      const source = read(file);
      expect(source).toMatch(/\{\s*!?demoMode\s*(\?|&&)|&&\s*!?demoMode\s*&&/);
      expect(source).toContain(notice);
    });
  }

  it('passes the flag to every component that branches on it', () => {
    expect(read('src/pages/settings/members.astro')).toContain('demoMode={demoMode}');
    expect(read('src/pages/settings/profile.astro')).toContain('demoMode={demoMode}');
    expect(read('src/pages/settings/security.astro')).toContain('demoMode={demoMode}');
  });

  it('hides app passwords and active sessions', () => {
    expect(read('src/pages/settings/apps.astro')).toMatch(/\{\s*!demoMode\s*&&/);
    expect(read('src/pages/settings/security.astro')).toMatch(
      /\{\s*!demoMode\s*&&\s*<SecuritySessionsCard/
    );
  });
});
