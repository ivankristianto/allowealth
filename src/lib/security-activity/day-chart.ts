export interface ActivityDay {
  date: string;
  you: number;
  apps: number;
}

export interface ActivityBar extends ActivityDay {
  total: number;
  height: number;
  isCut: boolean;
}

const MAX_CUT_DAYS = 3;
const MIN_CUT_TOTAL = 40;
const CUT_RATIO = 4;
const CUT_HEIGHT = 100;
const TALLEST_WHOLE_BAR = 70;

function cutDayCount(totals: number[]): number {
  const busiest = totals.filter((total) => total > 0).sort((a, b) => b - a);
  for (let count = MAX_CUT_DAYS; count > 0; count -= 1) {
    const next = busiest[count];
    const smallestCut = busiest[count - 1];
    if (next && smallestCut >= MIN_CUT_TOTAL && smallestCut > next * CUT_RATIO) return count;
  }
  return 0;
}

export function activityBars(days: ActivityDay[]): ActivityBar[] {
  const totals = days.map((day) => day.you + day.apps);
  const busiest = [...totals].sort((a, b) => b - a);
  const cutDays = cutDayCount(totals);
  const cutFrom = cutDays > 0 ? busiest[cutDays - 1] : Infinity;
  const tallestWhole = Math.max(busiest[cutDays] ?? 0, 1);
  const wholeHeight = cutDays > 0 ? TALLEST_WHOLE_BAR : 100;

  return days.map((day, index) => {
    const total = totals[index];
    const isCut = total >= cutFrom;
    return {
      ...day,
      total,
      isCut,
      height: isCut ? CUT_HEIGHT : (total / tallestWhole) * wholeHeight,
    };
  });
}
