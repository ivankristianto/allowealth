import { describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import {
  SETTINGS_SECTIONS,
  isSettingsSectionPath,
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
    expect(sectionsInGroup('workspace').map((s) => s.id)).toEqual(['workspace', 'members', 'data']);
  });

  it('throws on an unknown section id', () => {
    expect(() => settingsSection('billing')).toThrow();
  });

  it('treats section pages, not the index, as settings mode', () => {
    expect(isSettingsSectionPath('/settings')).toBe(false);
    expect(isSettingsSectionPath('/settings/')).toBe(false);
    expect(isSettingsSectionPath('/settings/security')).toBe(true);
    expect(isSettingsSectionPath('/settings/security/')).toBe(true);
    expect(isSettingsSectionPath('/settings/securityx')).toBe(false);
    expect(isSettingsSectionPath('/dashboard')).toBe(false);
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
