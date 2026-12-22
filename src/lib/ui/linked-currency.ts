export function linksCarryCurrency(pathname: string): boolean {
  return /^\/(?:reports|calculators)(?:\/|$)/.test(pathname);
}
