export type AccountPriority = 'high' | 'medium' | 'low' | 'none';

export const PRIORITY_THRESHOLDS = {
  HIGH: 30, // >30 days since update
  MEDIUM: 14, // >14 days since update
  LOW: 7, // >7 days since update
} as const;

export interface PriorityResult {
  priority: AccountPriority;
  daysSinceUpdate: number;
  needsUpdate: boolean;
  lastUpdated: Date | null;
}

/**
 * Calculate account priority based on last updated date
 *
 * @param lastUpdated - Last updated date (null if never updated)
 * @returns Priority result with priority level, days since update, and update flag
 *
 * @example
 * calculateAccountPriority(new Date(Date.now() - 35 * 24 * 60 * 60 * 1000)) // 35 days ago
 * // Returns { priority: 'high', daysSinceUpdate: 35, needsUpdate: true, lastUpdated: Date }
 *
 * calculateAccountPriority(new Date()) // Today
 * // Returns { priority: 'none', daysSinceUpdate: 0, needsUpdate: false, lastUpdated: Date }
 */
export function calculateAccountPriority(
  lastUpdated: Date | null | undefined,
  now: Date = new Date()
): PriorityResult {
  if (!lastUpdated) {
    // Treat never-updated accounts as high priority
    return {
      priority: 'high',
      daysSinceUpdate: Number.MAX_SAFE_INTEGER,
      needsUpdate: true,
      lastUpdated: null,
    };
  }

  const daysSinceUpdate = Math.floor(
    (now.getTime() - lastUpdated.getTime()) / (1000 * 60 * 60 * 24)
  );

  let priority: AccountPriority;
  if (daysSinceUpdate > PRIORITY_THRESHOLDS.HIGH) {
    priority = 'high';
  } else if (daysSinceUpdate > PRIORITY_THRESHOLDS.MEDIUM) {
    priority = 'medium';
  } else if (daysSinceUpdate > PRIORITY_THRESHOLDS.LOW) {
    priority = 'low';
  } else {
    priority = 'none';
  }

  const needsUpdate = priority !== 'none';

  return {
    priority,
    daysSinceUpdate,
    needsUpdate,
    lastUpdated,
  };
}
