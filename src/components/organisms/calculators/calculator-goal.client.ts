import type { Chart } from 'chart.js';
import { TONE_DASH, TONE_TOKEN } from '@/lib/calculators/tone-classes';
import type { ChartGoal } from '@/lib/calculators/view';
import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import { getCssVar } from '@/lib/utils/chart-theme';

export const GOAL_HEADROOM = 1.15;

const LABEL_HEIGHT = 18;
const LABEL_GAP = 8;
const LABEL_PADDING = 3;
const MARK_RADIUS = 5;

interface Span {
  left: number;
  width: number;
}

export interface GoalLabels {
  target: Span | null;
  reached: Span | null;
}

const isClear = (one: Span, other: Span) =>
  one.left + one.width + LABEL_GAP <= other.left ||
  other.left + other.width + LABEL_GAP <= one.left;

export function placeGoalLabels(
  area: { left: number; right: number },
  targetWidth: number,
  reached?: { x: number; width: number }
): GoalLabels {
  const start = { left: area.left, width: targetWidth };
  if (!reached) return { target: start, reached: null };
  const mark = {
    left: Math.min(Math.max(reached.x - reached.width / 2, area.left), area.right - reached.width),
    width: reached.width,
  };
  if (isClear(start, mark)) return { target: start, reached: mark };
  const end = { left: area.right - targetWidth, width: targetWidth };
  return isClear(end, mark) ? { target: end, reached: mark } : { target: start, reached: null };
}

export function drawGoal(
  { ctx, chartArea, scales }: Pick<Chart, 'ctx' | 'chartArea' | 'scales'>,
  goal: ChartGoal,
  elapsedMonths: readonly number[],
  currency: Currency
): void {
  const { x, y } = scales;
  if (!x || !y) return;
  const color = getCssVar(TONE_TOKEN.target);
  const surface = getCssVar('--color-surface');
  const line = y.getPixelForValue(Number(goal.amount));
  const targetText = `${goal.label} ${formatMoneyString(goal.amount, currency)}`;

  ctx.save();
  ctx.font = `600 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash(TONE_DASH.target);
  ctx.beginPath();
  ctx.moveTo(chartArea.left, line);
  ctx.lineTo(chartArea.right, line);
  ctx.stroke();
  ctx.setLineDash([]);

  const mark = goal.reached && {
    x: x.getPixelForValue(elapsedMonths.indexOf(goal.reached.month)),
    width: ctx.measureText(goal.reached.label).width + LABEL_PADDING * 2,
  };
  const labels = placeGoalLabels(
    chartArea,
    ctx.measureText(targetText).width + LABEL_PADDING * 2,
    mark
  );
  const middle = line - LABEL_HEIGHT / 2 - MARK_RADIUS;
  const write = (text: string, span: Span | null) => {
    if (!span) return;
    ctx.fillStyle = surface;
    ctx.fillRect(span.left, middle - LABEL_HEIGHT / 2, span.width, LABEL_HEIGHT);
    ctx.fillStyle = color;
    ctx.fillText(text, span.left + LABEL_PADDING, middle);
  };
  write(targetText, labels.target);
  if (mark && goal.reached) {
    write(goal.reached.label, labels.reached);
    ctx.beginPath();
    ctx.arc(mark.x, line, MARK_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = surface;
    ctx.stroke();
  }
  ctx.restore();
}
