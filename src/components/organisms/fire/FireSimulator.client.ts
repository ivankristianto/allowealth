/** Reruns the projection when a simulator control moves and updates the text, table and chart. */
import { Chart } from '@/lib/chart-setup';
import type { Currency } from '@/lib/constants/currency';
import {
  projectPortfolio,
  targetYearIndex,
  type Projection,
  type ProjectionInputs,
  type ProjectionOptions,
} from '@/lib/fire/projection';
import {
  buildSimulatorReadout,
  buildSimulatorRows,
  yearLabel,
  type SimulatorReadoutContext,
} from '@/lib/fire/simulator-readout';
import { stripAmountFormatting, attachAmountFormatter } from '@/lib/formatting/amount-input';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { getChartThemeColors, getCssVar } from '@/lib/utils/chart-theme';

interface SimulatorModel {
  inputs: ProjectionInputs;
  currency: Currency;
  targetMode: 'age' | 'years';
  multiples: { primary: string; conservative: string };
}

type LineChart = Chart<'line', number[], string>;

function readModel(root: HTMLElement): SimulatorModel | null {
  try {
    return JSON.parse(root.dataset.simModel ?? '') as SimulatorModel;
  } catch {
    return null;
  }
}

function setText(root: HTMLElement, selector: string, text: string): void {
  const element = root.querySelector(selector);
  if (element && element.textContent !== text) element.textContent = text;
}

function lineColors() {
  const theme = getChartThemeColors();
  return { ...theme, portfolio: theme.accent, target: getCssVar('--color-ink-muted') };
}

function applyTheme(chart: LineChart): void {
  const colors = lineColors();
  const [portfolio, primary, conservative] = chart.data.datasets;
  if (portfolio) {
    portfolio.borderColor = colors.portfolio;
    portfolio.pointBackgroundColor = colors.portfolio;
  }
  for (const dataset of [primary, conservative]) {
    if (dataset) dataset.borderColor = colors.target;
  }
  const { plugins, scales } = chart.options;
  if (plugins?.legend?.labels) plugins.legend.labels.color = colors.legendText;
  if (plugins?.tooltip) {
    plugins.tooltip.backgroundColor = colors.tooltipBg;
    plugins.tooltip.titleColor = colors.tooltipTitle;
    plugins.tooltip.bodyColor = colors.tooltipBody;
  }
  for (const axis of [scales?.x, scales?.y]) {
    if (axis?.ticks) axis.ticks.color = colors.tickText;
    if (axis?.grid) axis.grid.color = colors.gridLine;
  }
}

function createChart(canvas: HTMLCanvasElement, model: SimulatorModel): LineChart {
  const chart: LineChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        { label: 'Projected portfolio', data: [], borderWidth: 2.5, tension: 0.2, pointRadius: 0 },
        {
          label: `${model.multiples.primary}x target`,
          data: [],
          borderWidth: 1.5,
          borderDash: [7, 4],
          pointRadius: 0,
          stepped: true,
        },
        {
          label: `${model.multiples.conservative}x target`,
          data: [],
          borderWidth: 1.5,
          borderDash: [2, 4],
          pointRadius: 0,
          stepped: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      // Values follow the slider under the thumb; a tween would trail it
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { usePointStyle: true, pointStyle: 'line', padding: 16, font: { size: 13 } },
        },
        tooltip: {
          padding: 10,
          cornerRadius: 8,
          callbacks: {
            label: (item) =>
              `${item.dataset.label ?? ''}: ${formatCurrency(item.parsed.y ?? 0, model.currency, { trimZeroFraction: true })}`,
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
          border: { display: false },
          ticks: {
            maxTicksLimit: 6,
            font: { size: 13 },
            callback: (value) => formatCurrency(Number(value), model.currency, { compact: true }),
          },
        },
      },
    },
  });
  applyTheme(chart);
  return chart;
}

function drawChart(chart: LineChart, projection: Projection, targetIndex: number): void {
  const { years } = projection;
  chart.data.labels = years.map((year) =>
    year.age === null ? String(year.year) : String(year.age)
  );
  const series = [
    years.map((year) => Number(year.portfolio)),
    years.map((year) => Number(year.targetPrimary)),
    years.map((year) => Number(year.targetConservative)),
  ];
  chart.data.datasets.forEach((dataset, index) => {
    dataset.data = series[index] ?? [];
  });
  const portfolio = chart.data.datasets[0];
  if (portfolio) portfolio.pointRadius = years.map((year) => (year.index === targetIndex ? 5 : 0));
  chart.update('none');
}

function initSimulator(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-fire-sim]');
  const model = root && readModel(root);
  if (!root || !model) return;

  const returnInput = root.querySelector<HTMLInputElement>('[data-sim-return]');
  const targetInput = root.querySelector<HTMLInputElement>('[data-sim-target]');
  const deployInput = root.querySelector<HTMLInputElement>('[data-sim-deploy]');
  const redirectInput = root.querySelector<HTMLInputElement>('[data-sim-redirect]');
  const trimInput = root.querySelector<HTMLInputElement>('[data-sim-trim]');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-sim-chart] canvas');
  const rows = document.querySelector('[data-sim-rows]');
  if (!returnInput || !targetInput || !trimInput) return;

  const context: SimulatorReadoutContext = {
    currency: model.currency,
    decimals: model.inputs.decimals,
    targetMode: model.targetMode,
    multiples: model.multiples,
  };
  const chart = canvas ? createChart(canvas, model) : null;
  const formatter = attachAmountFormatter(trimInput, model.currency);

  const readOptions = (): ProjectionOptions => {
    const trim = stripAmountFormatting(trimInput.value, model.currency);
    return {
      realReturnPct: Number(returnInput.value).toFixed(1),
      deployExcessCash: deployInput?.checked ?? false,
      redirectRolloffs: redirectInput?.checked ?? false,
      annualTrim: /^\d+(\.\d+)?$/.test(trim) ? trim : '0',
    };
  };

  const render = (): void => {
    const options = readOptions();
    const target = Number(targetInput.value);
    const targetIndex = targetYearIndex(model.inputs, model.targetMode, target);
    const projection = projectPortfolio(model.inputs, options);
    const readout = buildSimulatorReadout(context, projection, targetIndex);
    const targetText =
      model.targetMode === 'age' ? `Age ${target}` : `${target} ${target === 1 ? 'year' : 'years'}`;

    setText(root, '[data-sim-return-output]', `${options.realReturnPct}%`);
    returnInput.setAttribute(
      'aria-valuetext',
      `${options.realReturnPct} percent a year after inflation`
    );
    setText(root, '[data-sim-target-output]', targetText);
    targetInput.setAttribute('aria-valuetext', targetText);
    setText(root, '[data-sim-target-label]', readout.targetLabel);
    setText(root, '[data-sim-portfolio]', readout.portfolio);
    setText(root, '[data-sim-gap]', readout.gap);
    setText(root, '[data-sim-reaches-primary]', readout.reachesPrimary);
    setText(root, '[data-sim-reaches-conservative]', readout.reachesConservative);

    // The server rendered one row per projected year; only their text changes
    buildSimulatorRows(context, projection).forEach((row, index) => {
      const cells = rows?.children[index]?.children;
      if (!cells) return;
      const values = [
        row.when,
        row.contribution,
        row.portfolio,
        row.targetPrimary,
        row.targetConservative,
      ];
      values.forEach((value, cell) => {
        const element = cells[cell];
        if (element && element.textContent !== value) element.textContent = value;
      });
    });

    if (chart) drawChart(chart, projection, targetIndex);
    root.dataset.simTargetYear = yearLabel(projection.years[targetIndex] ?? projection.years[0]!);
  };

  for (const input of [returnInput, targetInput, trimInput]) {
    input.addEventListener('input', render);
  }
  deployInput?.addEventListener('change', render);
  redirectInput?.addEventListener('change', render);

  const themeObserver = new MutationObserver(() => {
    if (!chart) return;
    applyTheme(chart);
    chart.update('none');
  });
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });

  signal.addEventListener('abort', () => {
    themeObserver.disconnect();
    formatter.cleanup();
    chart?.destroy();
  });

  render();
}

onPageReady(initSimulator);
