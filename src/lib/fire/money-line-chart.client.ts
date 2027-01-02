import type { ChartDataset, Plugin } from 'chart.js';
import { Chart } from '@/lib/chart-setup';
import type { Currency } from '@/lib/constants/currency';
import type { FireProjectionResponse } from '@/lib/contracts/fire-analytics';
import { axisCaption, axisTick, axisUnit, type AxisUnit } from '@/lib/fire/axis-unit';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { getChartThemeColors } from '@/lib/utils/chart-theme';

type Points = Array<number | null>;
export type LineChart = Chart<'line', Points, string>;

interface MoneyLineChartOptions {
  canvas: HTMLCanvasElement;
  currency: Currency;
  datasets: Array<Omit<ChartDataset<'line', Points>, 'data'>>;
  lineColors: () => string[];
  showLegend: boolean;
  headroom?: string;
  plugins?: Plugin<'line'>[];
}

export interface MoneyLineChart {
  chart: LineChart;
  plot(years: FireProjectionResponse['years'], series: Points[]): void;
  destroy(): void;
}

export function createMoneyLineChart(setup: MoneyLineChartOptions): MoneyLineChart {
  const { canvas, currency, datasets, lineColors, showLegend, headroom, plugins } = setup;
  let unit: AxisUnit = { divisor: 1, label: '' };

  const chart: LineChart = new Chart<'line', Points, string>(canvas, {
    type: 'line',
    data: { labels: [], datasets: datasets.map((dataset) => ({ ...dataset, data: [] })) },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: showLegend,
          position: 'bottom',
          labels: { usePointStyle: true, pointStyle: 'line', padding: 16, font: { size: 13 } },
        },
        tooltip: {
          padding: 10,
          cornerRadius: 8,
          callbacks: {
            label: (item) =>
              `${item.dataset.label ?? ''}: ${formatCurrency(item.parsed.y ?? 0, currency, { trimZeroFraction: true })}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { maxTicksLimit: 8, font: { size: 13 } },
        },
        y: {
          beginAtZero: true,
          grace: headroom,
          border: { display: false },
          ticks: {
            maxTicksLimit: 6,
            font: { size: 13 },
            callback: (value) => axisTick(Number(value), unit),
          },
        },
      },
    },
    plugins,
  });

  const applyTheme = (): void => {
    const theme = getChartThemeColors();
    const colors = lineColors();
    chart.data.datasets.forEach((dataset, index) => {
      dataset.borderColor = colors[index];
      dataset.pointBackgroundColor = colors[index];
    });
    const { plugins: pluginOptions, scales } = chart.options;
    if (pluginOptions?.legend?.labels) pluginOptions.legend.labels.color = theme.legendText;
    if (pluginOptions?.tooltip) {
      pluginOptions.tooltip.backgroundColor = theme.tooltipBg;
      pluginOptions.tooltip.titleColor = theme.tooltipTitle;
      pluginOptions.tooltip.bodyColor = theme.tooltipBody;
    }
    for (const axis of [scales?.x, scales?.y]) {
      if (axis?.ticks) axis.ticks.color = theme.tickText;
      if (axis?.grid) axis.grid.color = theme.gridLine;
    }
  };
  applyTheme();

  const themeObserver = new MutationObserver(() => {
    applyTheme();
    chart.update('none');
  });
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });

  return {
    chart,
    plot(years, series) {
      chart.data.labels = years.map((year) => String(year.age ?? year.year));
      chart.data.datasets.forEach((dataset, index) => {
        dataset.data = series[index] ?? [];
      });
      unit = axisUnit(Math.max(0, ...series.flat().map((value) => value ?? 0)));
      const caption = canvas.parentElement?.parentElement?.querySelector('[data-axis-unit]');
      if (caption) caption.textContent = axisCaption(currency, unit);
      chart.update('none');
    },
    destroy() {
      themeObserver.disconnect();
      chart.destroy();
    },
  };
}
