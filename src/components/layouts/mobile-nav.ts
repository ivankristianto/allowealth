/** True when `currentPath` is `href` or below it; `/` counts as the dashboard. */
export function isNavPathActive(href: string, currentPath: string, exact = false): boolean {
  const path = currentPath.replace(/\/$/, '');
  if (path === href) return true;
  if (exact) return false;
  if (href === '/dashboard' && path === '') return true;
  return path.startsWith(href + '/');
}
