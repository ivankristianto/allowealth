/** The settings area: its sections, and where retired settings, profile and security URLs now live. */

export type SettingsGroupId = 'you' | 'workspace';

export interface SettingsSection {
  id: string;
  href: string;
  label: string;
  description: string;
  group: SettingsGroupId;
  /** Opens for a super admin. Only sections about their own sign-in, since they have no workspace. */
  superAdmin?: true;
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
    superAdmin: true,
  },
  {
    id: 'security',
    href: '/settings/security',
    label: 'Sign-in & security',
    description: 'Two-step, passkeys, password, Google, devices',
    group: 'you',
    superAdmin: true,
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
    id: 'offline-copy',
    href: '/settings/offline-copy',
    label: 'Offline copy',
    description: 'Read your numbers without internet',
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
    id: 'fire',
    href: '/settings/fire',
    label: 'FIRE plan',
    description: 'Birth year, target age, return and withdrawal rates',
    group: 'workspace',
  },
  {
    id: 'exchange-rates',
    href: '/settings/exchange-rates',
    label: 'Exchange rates',
    description: 'Monthly rates between your two currencies',
    group: 'workspace',
  },
  {
    id: 'sinking-funds',
    href: '/settings/sinking-funds',
    label: 'Sinking funds',
    description: 'Cash set aside each month for known costs',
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

export interface SectionAudience {
  superAdmin: boolean;
}

const EVERYONE: SectionAudience = { superAdmin: false };

export function sectionsInGroup(
  group: SettingsGroupId,
  audience: SectionAudience = EVERYONE
): SettingsSection[] {
  return SETTINGS_SECTIONS.filter(
    (section) => section.group === group && (!audience.superAdmin || section.superAdmin)
  );
}

export function groupsFor(
  audience: SectionAudience = EVERYONE
): Array<{ id: SettingsGroupId; label: string }> {
  return SETTINGS_GROUPS.filter((group) => sectionsInGroup(group.id, audience).length > 0);
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/** Retired URLs that 301 into a super admin section, so the guard must let them through. */
const SUPER_ADMIN_LEGACY_PATHS = ['/profile', '/security'];

/** Exact paths a super admin may open under the workspace routes: the index and their own sections. */
export function isSuperAdminSettingsPath(path: string): boolean {
  const normalized = withoutTrailingSlash(path);
  return (
    normalized === SETTINGS_INDEX_PATH ||
    SUPER_ADMIN_LEGACY_PATHS.includes(normalized) ||
    SETTINGS_SECTIONS.some((section) => section.superAdmin && section.href === normalized)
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
