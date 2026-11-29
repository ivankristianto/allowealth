/** True when `currentPath` is `href` or below it; `/` counts as the dashboard. */
export function isNavPathActive(href: string, currentPath: string): boolean {
  if (currentPath === href) return true;
  if (href === '/dashboard' && currentPath === '/') return true;
  return currentPath.startsWith(href + '/');
}
