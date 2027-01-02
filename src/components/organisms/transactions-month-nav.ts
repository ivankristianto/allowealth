/** Prev and next availability for a month list sorted newest first, as the page sends it. */
export function monthNavState(
  monthKeys: readonly string[],
  currentMonth: string
): { hasPrev: boolean; hasNext: boolean } {
  const index = monthKeys.indexOf(currentMonth);
  return {
    hasPrev: index >= 0 && index < monthKeys.length - 1,
    hasNext: index > 0,
  };
}
