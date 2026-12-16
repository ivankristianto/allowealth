export function canFormatPrincipal(value: string): boolean {
  const groups = value.trim().replace(/^-/, '').split(/[.,]/);
  if (!groups.every((group) => /^\d*$/.test(group))) return false;
  if (groups.length < 3) return true;

  // The last group may be incomplete while typing or contain fractional digits.
  const [leading, ...middle] = groups.slice(0, -1);
  return /^\d{1,3}$/.test(leading) && middle.every((group) => /^\d{3}$/.test(group));
}
