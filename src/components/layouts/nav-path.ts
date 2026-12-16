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
