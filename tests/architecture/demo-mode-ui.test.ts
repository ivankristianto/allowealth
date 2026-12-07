/**
 * The server refuses account, sign-in and member changes in demo mode (request-guard.ts);
 * the UI must say so instead of offering forms that fail. Bun can't render .astro, so
 * each rule checks that the guard directly wraps the control or notice it decides.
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

// (?:(?!demoMode)[\s\S])*? stops a match from borrowing a neighbouring branch's guard
const ANY = '(?:(?!demoMode)[\\s\\S])*?';
const guard = (pattern: string) => new RegExp(pattern.replaceAll('~', ANY));

const DEMO_GUARDS: Array<[file: string, what: string, pattern: RegExp]> = [
  [
    'src/components/organisms/settings/SettingsMembersPanel.astro',
    'hides Invite Member',
    guard(
      String.raw`\{\s*isAdmin\s*&&\s*!demoMode\s*&&\s*\(~data-open-modal="invite-member-modal"`
    ),
  ],
  [
    'src/components/organisms/settings/SettingsMembersPanel.astro',
    'hides pending invitations',
    guard(
      String.raw`\{\s*!demoMode\s*&&\s*isAdmin\s*&&\s*invitations\.length > 0~data-cancel-invitation`
    ),
  ],
  [
    'src/components/organisms/settings/SettingsMembersPanel.astro',
    'hides the empty-invitations hint',
    guard(String.raw`\{\s*!demoMode\s*&&\s*isAdmin\s*&&\s*invitations\.length === 0`),
  ],
  [
    'src/components/organisms/settings/SettingsMembersPanel.astro',
    'shows the invitations notice',
    guard(
      String.raw`\{\s*isAdmin\s*&&\s*demoMode\s*&&\s*\(~Member invitations are disabled in demo mode`
    ),
  ],
  [
    'src/components/organisms/ManageAccountForms.astro',
    'swaps the profile forms for a notice',
    guard(String.raw`\{\s*demoMode\s*\?\s*\(~disabled in demo mode~\)\s*:\s*\(~<form`),
  ],
  [
    'src/pages/settings/security.astro',
    'swaps two-step verification for a notice',
    guard(String.raw`\{\s*demoMode\s*\?\s*\(~demoNotice\('Two-step~\)\s*:\s*\(\s*<SecurityMfaCard`),
  ],
  [
    'src/pages/settings/security.astro',
    'swaps the password form for a notice',
    guard(
      String.raw`\{\s*demoMode\s*\?\s*\(~demoNotice\('Password changes'\)~\)\s*:\s*\(\s*<PasswordChangeForm`
    ),
  ],
  [
    'src/pages/settings/security.astro',
    'hides active sessions',
    guard(String.raw`\{\s*!demoMode\s*&&\s*<SecuritySessionsCard`),
  ],
  [
    'src/components/molecules/SecurityPasskeysCard.astro',
    'swaps Add passkey for a notice',
    guard(String.raw`\{\s*demoMode\s*\?\s*\(~Disabled in demo~\)\s*:\s*\(`),
  ],
  [
    'src/components/molecules/SecurityPasskeysCard.astro',
    'hides passkey delete',
    guard(String.raw`\{\s*!demoMode\s*&&\s*\(~data-action="delete-passkey"`),
  ],
  [
    'src/pages/settings/apps.astro',
    'hides app passwords',
    guard(String.raw`\{\s*!demoMode\s*&&\s*\(\s*<SecurityAppPasswordsCard`),
  ],
];

describe('demo mode in the UI', () => {
  for (const file of PAGES_READING_THE_FLAG) {
    it(`${file} reads the demo flag at render time`, () => {
      expect(read(file)).toMatch(/isDemoMode\(\)/);
    });
  }

  for (const [file, what, pattern] of DEMO_GUARDS) {
    it(`${file} ${what}`, () => {
      expect(read(file)).toMatch(pattern);
    });
  }

  it('passes the flag to every component that branches on it', () => {
    expect(read('src/pages/settings/members.astro')).toContain('demoMode={demoMode}');
    expect(read('src/pages/settings/profile.astro')).toContain('demoMode={demoMode}');
    expect(read('src/pages/settings/security.astro')).toContain('demoMode={demoMode}');
  });
});
