import { Chart } from '@/lib/chart-setup';
import { TONE_DASH, TONE_SWATCH, TONE_TOKEN } from '@/lib/calculators/tone-classes';
import { monthTick, readChart, type ChartReading } from '@/lib/calculators/chart-reading';
import type { CalculatorChart, SeriesTone } from '@/lib/calculators/view';
import type { Currency } from '@/lib/constants/currency';
import { axisCaption, axisTick, axisUnit, type AxisUnit } from '@/lib/fire/axis-unit';
import { getChartThemeColors, getCssVar } from '@/lib/utils/chart-theme';
import { drawGoal, GOAL_HEADROOM } from './calculator-goal.client';

type MixedChart = Chart<'bar' | 'line', (number | null)[], string>;

export interface ToneItem {
  tone?: SeriesTone;
  text: string;
  value?: string | null;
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

const NOTHING_DRAWN: CalculatorChart = { elapsedMonths: [], series: [] };

function tickText(value: number, unit: AxisUnit): string {
  const tick = axisTick(value, unit);
  return tick.length > 7 ? Number(tick).toExponential(0) : tick;
}

export function fillChartTable(table: HTMLTableElement, readings: readonly ChartReading[]): void {
  const cell = (tag: 'th' | 'td', text: string, scope?: 'col' | 'row') => {
    const node = table.ownerDocument.createElement(tag);
    node.textContent = text;
    if (scope) node.setAttribute('scope', scope);
    return node;
  };
  const labels = readings[0]?.items.map(({ text }) => text) ?? [];
  table
    .querySelector('thead tr')!
    .replaceChildren(...['Time', ...labels].map((label) => cell('th', label, 'col')));
  table.querySelector('tbody')!.replaceChildren(
    ...readings.map(({ name, note, items }) => {
      const row = table.ownerDocument.createElement('tr');
      row.append(
        cell('th', [name, note].filter(Boolean).join(', '), 'row'),
        ...items.map(({ value }) => cell('td', value ?? 'None'))
      );
      return row;
    })
  );
}

export function bindChart(figure: HTMLElement, currency: Currency, signal: AbortSignal) {
  const canvas = figure.querySelector('canvas')!;
  const plot = figure.querySelector<HTMLElement>('[data-calc-plot]')!;
  const reader = figure.querySelector<HTMLInputElement>('[data-calc-reader]')!;
  const readout = figure.querySelector<HTMLElement>('[data-calc-readout]')!;
  const template = figure.querySelector<HTMLTemplateElement>('[data-calc-readout-template]')!;
  const axis = figure.querySelector<HTMLElement>('[data-calc-axis]')!;
  const table = figure.querySelector<HTMLTableElement>('[data-calc-chart-table]')!;
  const startsAtEnd = figure.dataset.startAt === 'last';
  let drawn = NOTHING_DRAWN;
  let readings: ChartReading[] = [];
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
            callback: (value) => tickText(Number(value), unit),
          },
        },
      },
    },
    plugins: [
      {
        id: 'selected-year',
        beforeDatasetsDraw: ({ ctx, chartArea, scales }) => {
          const { x } = scales;
          if (!x || drawn.elapsedMonths.length === 0) return;
          const width = chartArea.width / drawn.elapsedMonths.length;
          ctx.save();
          ctx.fillStyle = getCssVar('--color-surface-strong');
          ctx.globalAlpha = 0.6;
          const left = x.getPixelForValue(selected) - width / 2;
          ctx.fillRect(left, chartArea.top, width, chartArea.height);
          ctx.restore();
        },
        afterDatasetsDraw: (drawing) => {
          if (drawn.goal) drawGoal(drawing, drawn.goal, drawn.elapsedMonths, currency);
        },
      },
    ],
  });

  const paint = () => {
    const theme = getChartThemeColors();
    const surface = getCssVar('--color-surface');
    chart.data.labels = drawn.elapsedMonths.map(monthTick);
    chart.data.datasets = drawn.series.map(({ label, tone, mark, amounts }, index) => {
      const color = getCssVar(TONE_TOKEN[tone]);
      const data = amounts.map((amount) => (amount === null ? null : Number(amount)));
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
            spanGaps: true,
            pointRadius: amounts.filter((amount) => amount !== null).length === 1 ? 4 : 0,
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
    selected = Math.min(Math.max(index, 0), Math.max(drawn.elapsedMonths.length - 1, 0));
    const reading = readings[selected];
    const name = reading?.name ?? '';
    const items = reading?.items.filter(({ value }) => value !== null) ?? [];
    fillToneItems(readout, template, [
      { text: name },
      ...items,
      ...(reading?.note ? [{ text: reading.note }] : []),
    ]);
    reader.value = String(selected);
    reader.setAttribute(
      'aria-valuetext',
      [name, ...items.map(({ text, value }) => `${text} ${value}`), reading?.note]
        .filter(Boolean)
        .join(', ')
    );
    chart.draw();
  };

  const pick = (index: number) => {
    picked = index !== resting;
    if (index !== selected) select(index);
  };
  const pickAt = (event: PointerEvent) => {
    const x = chart.scales.x;
    if (!x || drawn.elapsedMonths.length === 0) return;
    const offset = event.clientX - canvas.getBoundingClientRect().left;
    pick(Math.min(Math.max(x.getValueForPixel(offset) ?? 0, 0), drawn.elapsedMonths.length - 1));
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

  const draw = (next: CalculatorChart) => {
    const last = Math.max(next.elapsedMonths.length - 1, 0);
    const monthBefore = drawn.elapsedMonths[selected];
    drawn = next;
    readings = readChart(next, currency);
    resting = startsAtEnd ? last : 0;
    reader.max = String(last);
    const amounts = [next.total?.amounts ?? [], ...next.series.map((one) => one.amounts)].flat();
    unit = axisUnit(Math.max(0, Number(next.goal?.amount ?? 0), ...amounts.map(Number)));
    axis.textContent = axisCaption(currency, unit);
    fillChartTable(table, readings);
    paint();
    const sameMonth = picked ? next.elapsedMonths.indexOf(monthBefore ?? -1) : -1;
    picked = sameMonth !== -1;
    readout.style.minHeight = '';
    select(resting);
    readout.style.minHeight = `${readout.offsetHeight}px`;
    if (picked) select(sameMonth);
  };

  return { draw, clear: () => draw(NOTHING_DRAWN) };
}
