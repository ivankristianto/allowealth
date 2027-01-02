import { SETTINGS_INDEX_PATH } from '@/lib/settings/sections';

/** True when the current path matches the link; dashboard also represents the root. */
export function isNavPathActive(
  href: string,
  currentPath: string,
  { exact = false }: { exact?: boolean } = {}
): boolean {
  const path = currentPath.length > 1 ? currentPath.replace(/\/$/, '') : currentPath;
  if (path === href) return true;
  if (exact) return false;
  if (href === '/dashboard' && path === '/') return true;
  return path.startsWith(href + '/');
}

export function navCurrentValue(
  href: string,
  currentPath: string,
  options?: { exact?: boolean }
): 'page' | 'location' | undefined {
  if (!isNavPathActive(href, currentPath, options)) return undefined;
  return href === SETTINGS_INDEX_PATH && !isNavPathActive(href, currentPath, { exact: true })
    ? 'location'
    : 'page';
}

export interface BackLink {
  href: string;
  label: string;
}
