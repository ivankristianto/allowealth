/** Grouped bars for the FIRE report's monthly income and net burn. */
import { Chart } from '@/lib/chart-setup';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { axisCaption, axisTick, axisUnit } from '@/lib/fire/axis-unit';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { getChartThemeColors, getCssVar } from '@/lib/utils/chart-theme';

interface CashflowData {
  currency: Currency;
  labels: string[];
  income: number[];
  netBurn: number[];
}

type BarChart = Chart<'bar', number[], string>;

function readData(container: HTMLElement): CashflowData | null {
  try {
    const data = JSON.parse(container.dataset.chartData ?? '') as CashflowData;
    return isValidCurrency(data.currency) && Array.isArray(data.labels) ? data : null;
  } catch {
    return null;
  }
}

function applyTheme(chart: BarChart): void {
  const theme = getChartThemeColors();
  const [income, netBurn] = chart.data.datasets;
  if (income) income.backgroundColor = getCssVar('--color-success');
  if (netBurn) netBurn.backgroundColor = getCssVar('--color-ink-muted');
  const { plugins, scales } = chart.options;
  if (plugins?.legend?.labels) plugins.legend.labels.color = theme.legendText;
  if (plugins?.tooltip) {
    plugins.tooltip.backgroundColor = theme.tooltipBg;
    plugins.tooltip.titleColor = theme.tooltipTitle;
    plugins.tooltip.bodyColor = theme.tooltipBody;
  }
  for (const axis of [scales?.x, scales?.y]) {
    if (axis?.ticks) axis.ticks.color = theme.tickText;
    if (axis?.grid) axis.grid.color = theme.gridLine;
  }
}

function initCashflowChart(signal: AbortSignal): void {
  const container = document.querySelector<HTMLElement>('[data-fire-cashflow-chart]');
  const canvas = container?.querySelector('canvas');
  const data = container && readData(container);
  if (!canvas || !data) return;

  const unit = axisUnit(Math.max(0, ...data.income, ...data.netBurn));
  const caption = container.parentElement?.querySelector('[data-axis-unit]');
  if (caption) caption.textContent = axisCaption(data.currency, unit);

  const chart: BarChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: data.labels,
      datasets: [
        {
          label: 'Income',
          data: data.income,
          borderRadius: 3,
          backgroundColor: getCssVar('--color-success'),
        },
        {
          label: 'Net burn',
          data: data.netBurn,
          borderRadius: 3,
          backgroundColor: getCssVar('--color-ink-muted'),
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { usePointStyle: true, pointStyle: 'rect', padding: 16, font: { size: 13 } },
        },
        tooltip: {
          padding: 10,
          cornerRadius: 8,
          callbacks: {
            label: (item) =>
              `${item.dataset.label ?? ''}: ${formatCurrency(item.parsed.y ?? 0, data.currency, { trimZeroFraction: true })}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { maxRotation: 0, autoSkip: true, font: { size: 13 } },
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          ticks: {
            maxTicksLimit: 6,
            font: { size: 13 },
            callback: (value) => axisTick(Number(value), unit),
          },
        },
      },
    },
  });
  applyTheme(chart);
  chart.update('none');

  const themeObserver = new MutationObserver(() => {
    applyTheme(chart);
    chart.update('none');
  });
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => {
    themeObserver.disconnect();
    chart.destroy();
  });
}

onPageReady(initCashflowChart);
