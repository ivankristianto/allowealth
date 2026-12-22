export const DATABASE_NAMES = ['upgraded', 'new-data'] as const;
export type DatabaseName = (typeof DATABASE_NAMES)[number];

export const PAGE_NAMES = [
  '/dashboard',
  '/transactions',
  '/accounts',
  '/accounts/[id]',
  '/recurring',
  '/schedule',
  '/budget',
  '/reports',
] as const;
export type PageName = (typeof PAGE_NAMES)[number];

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run bun run test:previous-release.`);
  return value;
}

export const PREVIOUS_RELEASE = requiredEnv('PREVIOUS_RELEASE');
export const DATABASE_URLS: Record<DatabaseName, string> = {
  upgraded: requiredEnv('UPGRADED_URL'),
  'new-data': requiredEnv('NEW_DATA_URL'),
};
export const SCHEMA_FILES = {
  before: requiredEnv('SCHEMA_BEFORE'),
  after: requiredEnv('SCHEMA_AFTER'),
};
export const CONTAINERS: Record<DatabaseName, string> = {
  upgraded: requiredEnv('UPGRADED_CONTAINER'),
  'new-data': requiredEnv('NEW_DATA_CONTAINER'),
};
