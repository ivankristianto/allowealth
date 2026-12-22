import { Chart } from '@/lib/chart-setup';
import { TONE_DASH, TONE_SWATCH, TONE_TOKEN } from '@/lib/calculators/tone-classes';
import type { CalculatorChart, ChartGoal, ChartSeries } from '@/lib/calculators/view';
import type { Currency } from '@/lib/constants/currency';
import { axisCaption, axisTick, axisUnit, type AxisUnit } from '@/lib/fire/axis-unit';
import { formatMoneyString } from '@/lib/fire/format';
import { getChartThemeColors, getCssVar } from '@/lib/utils/chart-theme';
import { drawGoal, GOAL_HEADROOM } from './calculator-goal.client';

type MixedChart = Chart<'bar' | 'line', (number | null)[], string>;

export interface ToneItem {
  tone?: ChartSeries['tone'];
  text: string;
  value?: string;
}

export function fillToneItems(
  host: HTMLElement,
  template: HTMLTemplateElement,
  items: readonly ToneItem[]
): void {
  host.replaceChildren(
    ...items.map(({ tone, text, value }) => {
      const item = template.content.cloneNode(true) as DocumentFragment;
      const swatch = item.querySelector<HTMLElement>('[data-calc-swatch]')!;
      swatch.hidden = !tone;
      if (tone) swatch.className = TONE_SWATCH[tone];
      item.querySelector('[data-calc-text]')!.textContent = text;
      const figure = item.querySelector('[data-calc-value]');
      if (figure) figure.textContent = value ?? '';
      return item;
    })
  );
}

export interface DrawnChart {
  points: CalculatorChart['points'];
  series: (ChartSeries & { pointNames?: readonly string[] })[];
  total?: CalculatorChart['total'];
  goal?: ChartGoal;
}

export function withKeptLine(
  chart: CalculatorChart,
  kept: CalculatorChart | undefined
): DrawnChart {
  const { series, total, goal } = chart;
  if (!kept?.keptLine) return { points: chart.points, series: [...series], total, goal };
  return {
    points: [...chart.points, ...kept.points.slice(chart.points.length)],
    series: [
      ...series,
      {
        label: 'Kept',
        tone: 'kept',
        mark: 'line',
        values: kept.keptLine,
        pointNames: kept.points.map(({ name }) => name),
      },
    ],
    total,
    goal,
  };
}

export function readoutAt(
  { points, series, total, goal }: DrawnChart,
  index: number,
  currency: Currency
): { name: string; items: ToneItem[] } {
  const items: ToneItem[] = [];
  const name = points[index]?.name ?? '';
  const add = (label: string, values: readonly string[], tone?: ChartSeries['tone']) => {
    const value = values[index];
    if (value !== undefined) {
      items.push({ tone, text: label, value: formatMoneyString(value, currency) });
    }
  };
  const labelAt = ({ label, pointNames }: DrawnChart['series'][number]) => {
    const other = pointNames?.[index];
    return other && other !== name ? `${label} ${other.toLowerCase()}` : label;
  };
  for (const one of series.filter(({ mark }) => mark === 'bar'))
    add(one.label, one.values, one.tone);
  if (total) add(total.label, total.values);
  for (const one of series.filter(({ mark }) => mark === 'line'))
    add(labelAt(one), one.values, one.tone);
  if (goal) {
    items.push({
      tone: 'target',
      text: goal.label,
      value: formatMoneyString(goal.amount, currency),
    });
    if (goal.reached?.index === index) items.push({ text: goal.reached.label });
  }
  return { name, items };
}

export function bindChart(figure: HTMLElement, currency: Currency, signal: AbortSignal) {
  const canvas = figure.querySelector('canvas')!;
  const plot = figure.querySelector<HTMLElement>('[data-calc-plot]')!;
  const reader = figure.querySelector<HTMLInputElement>('[data-calc-reader]')!;
  const readout = figure.querySelector<HTMLElement>('[data-calc-readout]')!;
  const template = figure.querySelector<HTMLTemplateElement>('[data-calc-readout-template]')!;
  const axis = figure.querySelector<HTMLElement>('[data-calc-axis]')!;
  let drawn: DrawnChart = { points: [], series: [] };
  let resting = 0;
  let selected = 0;
  let picked = false;
  let unit: AxisUnit = { divisor: 1, label: '' };

  const chart: MixedChart = new Chart(canvas, {
    type: 'bar',
    data: { labels: [], datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      events: [],
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { maxRotation: 0, autoSkipPadding: 12, font: { size: 13 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          border: { display: false },
          ticks: {
            maxTicksLimit: 5,
            font: { size: 13 },
            callback: (value) => axisTick(Number(value), unit),
          },
        },
      },
    },
    plugins: [
      {
        id: 'selected-year',
        beforeDatasetsDraw: ({ ctx, chartArea, scales }) => {
          const { x } = scales;
          if (!x || drawn.points.length === 0) return;
          const width = chartArea.width / drawn.points.length;
          ctx.save();
          ctx.fillStyle = getCssVar('--color-surface-strong');
          ctx.globalAlpha = 0.6;
          const left = x.getPixelForValue(selected) - width / 2;
          ctx.fillRect(left, chartArea.top, width, chartArea.height);
          ctx.restore();
        },
        afterDatasetsDraw: (drawing) => {
          if (drawn.goal) drawGoal(drawing, drawn.goal, currency);
        },
      },
    ],
  });

  const paint = () => {
    const theme = getChartThemeColors();
    const surface = getCssVar('--color-surface');
    chart.data.labels = drawn.points.map(({ tick }) => tick);
    chart.data.datasets = drawn.series.map(({ label, tone, mark, values }, index) => {
      const color = getCssVar(TONE_TOKEN[tone]);
      const data = drawn.points.map((_, point) =>
        values[point] === undefined ? null : Number(values[point])
      );
      return mark === 'bar'
        ? {
            type: 'bar',
            label,
            data,
            stack: 'bars',
            order: 1,
            backgroundColor: color,
            borderColor: surface,
            borderWidth: index === 0 ? 0 : { bottom: 1, top: 0, left: 0, right: 0 },
            borderSkipped: false,
            borderRadius: { topLeft: 2, topRight: 2 },
            categoryPercentage: 0.86,
            barPercentage: 1,
            maxBarThickness: 96,
          }
        : {
            type: 'line',
            label,
            data,
            stack: `line-${index}`,
            order: 0,
            borderColor: color,
            backgroundColor: color,
            borderWidth: 2,
            borderDash: TONE_DASH[tone],
            pointRadius: drawn.points.length === 1 ? 4 : 0,
          };
    });
    for (const scale of [chart.options.scales?.x, chart.options.scales?.y]) {
      if (scale?.ticks) scale.ticks.color = theme.tickText;
      if (scale?.grid) scale.grid.color = theme.gridLine;
    }
    if (chart.options.scales?.y) {
      chart.options.scales.y.suggestedMax = drawn.goal
        ? Number(drawn.goal.amount) * GOAL_HEADROOM
        : undefined;
    }
    chart.update('none');
  };

  const select = (index: number) => {
    selected = Math.min(Math.max(index, 0), Math.max(drawn.points.length - 1, 0));
    const { name, items } = readoutAt(drawn, selected, currency);
    fillToneItems(readout, template, [{ text: name }, ...items]);
    reader.value = String(selected);
    reader.setAttribute(
      'aria-valuetext',
      [name, ...items.map(({ text, value }) => (value ? `${text} ${value}` : text))].join(', ')
    );
    chart.draw();
  };

  const pick = (index: number) => {
    picked = index !== resting;
    if (index !== selected) select(index);
  };
  const pickAt = (event: PointerEvent) => {
    const x = chart.scales.x;
    if (!x || drawn.points.length === 0) return;
    const offset = event.clientX - canvas.getBoundingClientRect().left;
    pick(Math.min(Math.max(x.getValueForPixel(offset) ?? 0, 0), drawn.points.length - 1));
  };
  plot.addEventListener('pointermove', pickAt, { signal });
  plot.addEventListener('pointerdown', pickAt, { signal });
  plot.addEventListener(
    'pointerleave',
    (event) => {
      if (event.pointerType === 'mouse' && !reader.matches(':focus')) pick(resting);
    },
    { signal }
  );
  reader.addEventListener('input', () => pick(Number(reader.value)), { signal });

  const themeObserver = new MutationObserver(paint);
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => {
    themeObserver.disconnect();
    chart.destroy();
  });

  return {
    draw(next: DrawnChart, startAt: CalculatorChart['startAt']) {
      drawn = next;
      resting = startAt === 'last' ? Math.max(next.points.length - 1, 0) : 0;
      reader.max = String(Math.max(next.points.length - 1, 0));
      const highest = next.points.map((_, point) =>
        Math.max(
          Number(next.total?.values[point] ?? 0),
          ...next.series.map(({ values }) => Number(values[point] ?? 0))
        )
      );
      unit = axisUnit(Math.max(0, Number(next.goal?.amount ?? 0), ...highest));
      axis.textContent = axisCaption(currency, unit);
      paint();
      const reading = picked ? Math.min(selected, next.points.length - 1) : resting;
      readout.style.minHeight = '';
      select(resting);
      readout.style.minHeight = `${readout.offsetHeight}px`;
      if (reading !== resting) select(reading);
    },
  };
}
