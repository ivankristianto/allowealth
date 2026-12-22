import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  SETTINGS_SECTIONS,
  groupsFor,
  isSuperAdminSettingsPath,
  legacyProfileTarget,
  legacySecurityAnchorTarget,
  legacySecurityTarget,
  legacySettingsTabTarget,
  sectionsInGroup,
  settingsSection,
} from './sections';

describe('settings sections', () => {
  it('has a page for every section', () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(existsSync(`src/pages${section.href}.astro`)).toBe(true);
    }
  });

  it('splits the sections into the You and Workspace groups', () => {
    expect(sectionsInGroup('you').map((s) => s.id)).toEqual([
      'profile',
      'security',
      'apps',
      'activity',
    ]);
    expect(sectionsInGroup('workspace').map((s) => s.id)).toEqual([
      'workspace',
      'members',
      'fire',
      'exchange-rates',
      'sinking-funds',
      'data',
    ]);
  });

  it('throws on an unknown section id', () => {
    expect(() => settingsSection('billing')).toThrow();
  });
});

describe('settings for a super admin', () => {
  const superAdmin = { superAdmin: true };

  it('offers only their own profile and sign-in sections', () => {
    expect(sectionsInGroup('you', superAdmin).map((s) => s.id)).toEqual(['profile', 'security']);
    expect(sectionsInGroup('workspace', superAdmin)).toEqual([]);
    expect(groupsFor(superAdmin).map((g) => g.id)).toEqual(['you']);
  });

  it('keeps every section and both groups for workspace users', () => {
    expect(groupsFor().map((g) => g.id)).toEqual(['you', 'workspace']);
    expect(groupsFor({ superAdmin: false }).map((g) => g.id)).toEqual(['you', 'workspace']);
  });

  it('matches only the exact paths a super admin may open', () => {
    for (const path of [
      '/settings',
      '/settings/',
      '/settings/profile',
      '/settings/security/',
      '/profile',
      '/security',
    ]) {
      expect(isSuperAdminSettingsPath(path)).toBe(true);
    }
    for (const path of [
      '/settings/apps',
      '/settings/activity',
      '/settings/workspace',
      '/settings/members',
      '/settings/data',
      '/settings/profile/x',
      '/settings/securityx',
      '/settingsx',
      '/dashboard',
    ]) {
      expect(isSuperAdminSettingsPath(path)).toBe(false);
    }
  });
});

describe('legacy settings URLs', () => {
  it('maps every old settings tab hash to its section', () => {
    expect(legacySettingsTabTarget('#general')).toBe('/settings/workspace');
    expect(legacySettingsTabTarget('members')).toBe('/settings/members');
    expect(legacySettingsTabTarget('#notifications')).toBe('/settings');
    expect(legacySettingsTabTarget('#data')).toBe('/settings/data');
    expect(legacySettingsTabTarget('#server-stats')).toBe('/settings/data');
    expect(legacySettingsTabTarget('#nope')).toBeNull();
    expect(legacySettingsTabTarget('')).toBeNull();
  });

  it('sends /security to the sign-in section and keeps the query', () => {
    expect(legacySecurityTarget(new URL('https://x.test/security'))).toBe('/settings/security');
    expect(legacySecurityTarget(new URL('https://x.test/security?google-link-started=true'))).toBe(
      '/settings/security?google-link-started=true'
    );
  });

  it('sends a token activity filter to the activity section', () => {
    expect(
      legacySecurityTarget(new URL('https://x.test/security?activity_token=pat_1#recent-activity'))
    ).toBe('/settings/activity?activity_token=pat_1');
  });

  it('moves the old recent-activity anchor to the activity section', () => {
    expect(legacySecurityAnchorTarget('#recent-activity')).toBe('/settings/activity');
    expect(legacySecurityAnchorTarget('#recent-activity', '?a=1')).toBe('/settings/activity?a=1');
    expect(legacySecurityAnchorTarget('#sessions')).toBeNull();
  });

  it('sends /profile to the profile section and keeps the query', () => {
    expect(legacyProfileTarget(new URL('https://x.test/profile?x=1'))).toBe(
      '/settings/profile?x=1'
    );
  });
});

describe('settings area', () => {
  it('never loads server diagnostics; Server Stats is a planned row there', () => {
    for (const file of readdirSync('src/pages/settings')) {
      const source = readFileSync(`src/pages/settings/${file}`, 'utf8');
      expect(source).not.toContain('DiagnosticsService');
    }
    expect(readFileSync('src/pages/settings/data.astro', 'utf8')).toContain(
      "title: 'Server stats'"
    );
  });
});
