import { Database, House, Plug, RotateCcwClock, Shield, User, Users } from '@lucide/astro';

/** One icon per settings section, shared by the index and the sidebar. */
export const SETTINGS_SECTION_ICONS = {
  profile: User,
  security: Shield,
  apps: Plug,
  activity: RotateCcwClock,
  workspace: House,
  members: Users,
  data: Database,
} as const;

export type SettingsIconKey = keyof typeof SETTINGS_SECTION_ICONS;
