/** The settings area: its sections, and where retired settings, profile and security URLs now live. */

export type SettingsGroupId = 'you' | 'workspace';

export interface SettingsSection {
  id: string;
  href: string;
  label: string;
  description: string;
  group: SettingsGroupId;
}

export const SETTINGS_INDEX_PATH = '/settings';

export const SETTINGS_GROUPS: ReadonlyArray<{ id: SettingsGroupId; label: string }> = [
  { id: 'you', label: 'You' },
  { id: 'workspace', label: 'Workspace' },
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: 'profile',
    href: '/settings/profile',
    label: 'Profile',
    description: 'Name, email, phone and theme',
    group: 'you',
  },
  {
    id: 'security',
    href: '/settings/security',
    label: 'Sign-in & security',
    description: 'Two-step, passkeys, password, Google, devices',
    group: 'you',
  },
  {
    id: 'apps',
    href: '/settings/apps',
    label: 'Apps & API access',
    description: 'Connected AI apps and app passwords',
    group: 'you',
  },
  {
    id: 'activity',
    href: '/settings/activity',
    label: 'Security activity',
    description: 'Sign-ins, changes and token use',
    group: 'you',
  },
  {
    id: 'workspace',
    href: '/settings/workspace',
    label: 'Workspace',
    description: 'Name, currencies, week start, timezone',
    group: 'workspace',
  },
  {
    id: 'members',
    href: '/settings/members',
    label: 'Members',
    description: 'People in this workspace and invitations',
    group: 'workspace',
  },
  {
    id: 'data',
    href: '/settings/data',
    label: 'Data',
    description: 'Import and export transactions',
    group: 'workspace',
  },
];

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export function settingsSection(id: string): SettingsSection {
  const section = SETTINGS_SECTIONS.find((candidate) => candidate.id === id);
  if (!section) throw new Error(`Unknown settings section: ${id}`);
  return section;
}

export function sectionsInGroup(group: SettingsGroupId): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => section.group === group);
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** True inside a section page, where the sidebar lists the settings sections instead of the app. */
export function isSettingsSectionPath(path: string): boolean {
  const normalized = withoutTrailingSlash(path);
  return SETTINGS_SECTIONS.some(
    (section) => normalized === section.href || normalized.startsWith(`${section.href}/`)
  );
}

/** The old `/settings#<tab>` panels, for links and bookmarks made before the sections had URLs. */
const LEGACY_SETTINGS_TABS: Readonly<Record<string, string>> = {
  general: '/settings/workspace',
  members: '/settings/members',
  notifications: SETTINGS_INDEX_PATH,
  data: '/settings/data',
  'server-stats': '/settings/data',
};

/** The old `/security#<card>` anchors that now have a section of their own. */
const LEGACY_SECURITY_ANCHORS: Readonly<Record<string, string>> = {
  'recent-activity': '/settings/activity',
};

export function legacySettingsTabTarget(hash: string): string | null {
  return LEGACY_SETTINGS_TABS[hash.replace(/^#/, '')] ?? null;
}

export function legacySecurityAnchorTarget(hash: string, search = ''): string | null {
  const target = LEGACY_SECURITY_ANCHORS[hash.replace(/^#/, '')];
  return target ? `${target}${search}` : null;
}

/** Where a request for the retired `/security` page goes. Browsers keep the hash across the redirect. */
export function legacySecurityTarget(url: URL): string {
  const path = url.searchParams.has('activity_token') ? '/settings/activity' : '/settings/security';
  return `${path}${url.search}`;
}

export function legacyProfileTarget(url: URL): string {
  return `/settings/profile${url.search}`;
}
