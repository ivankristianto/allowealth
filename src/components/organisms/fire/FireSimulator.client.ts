/**
 * FIRE simulator controls. The projection is computed on the server: a control change asks
 * GET /api/reports/fire/projection for a new one. This script only formats and draws it.
 */
import { Chart } from '@/lib/chart-setup';
import type { FireProjectionResponse } from '@/lib/contracts/fire-analytics';
import { csrfFetch } from '@/lib/csrf-client';
import {
  PROJECTION_DEBOUNCE_MS,
  PROJECTION_ENDPOINT,
  projectionQuery,
  type SimulatorControls,
} from '@/lib/fire/projection-query';
import {
  buildSimulatorReadout,
  buildSimulatorRows,
  targetValueText,
  targetYearIndex,
  type SimulatorTargetMode,
} from '@/lib/fire/simulator-readout';
import { axisCaption, axisTick, axisUnit, type AxisUnit } from '@/lib/fire/axis-unit';
import { describeReadFailure } from '@/lib/fire/settings-request.client';
import { attachAmountFormatter, stripAmountFormatting } from '@/lib/formatting/amount-input';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { getChartThemeColors, getCssVar } from '@/lib/utils/chart-theme';

type LineChart = Chart<'line', number[], string>;

const ANNOUNCE_DELAY_MS = 600;

function readProjection(root: HTMLElement): FireProjectionResponse | null {
  try {
    return JSON.parse(root.dataset.simProjection ?? '') as FireProjectionResponse;
  } catch {
    return null;
  }
}

function setText(root: ParentNode, selector: string, text: string): void {
  const element = root.querySelector(selector);
  if (element && element.textContent !== text) element.textContent = text;
}

function applyTheme(chart: LineChart): void {
  const theme = getChartThemeColors();
  const target = getCssVar('--color-ink-muted');
  const [portfolio, primary, conservative] = chart.data.datasets;
  if (portfolio) {
    portfolio.borderColor = theme.accent;
    portfolio.pointBackgroundColor = theme.accent;
  }
  for (const dataset of [primary, conservative]) {
    if (dataset) dataset.borderColor = target;
  }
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

// Set on each draw, because the controls can move the axis from millions to billions
let unit: AxisUnit = { divisor: 1, label: '' };

function createChart(canvas: HTMLCanvasElement, projection: FireProjectionResponse): LineChart {
  const { currency, target_multiples: multiples } = projection;
  const chart: LineChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        { label: 'Projected portfolio', data: [], borderWidth: 2.5, tension: 0.2, pointRadius: 0 },
        {
          label: `${multiples.primary}x target`,
          data: [],
          borderWidth: 1.5,
          borderDash: [7, 4],
          pointRadius: 0,
          stepped: true,
        },
        {
          label: `${multiples.conservative}x target`,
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
      // A redraw follows every control change; a tween would trail the slider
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
  return chart;
}

/** Plot positions only: the figures a person reads come from the decimal strings. */
function drawChart(
  chart: LineChart,
  projection: FireProjectionResponse,
  targetIndex: number
): void {
  const { years } = projection;
  chart.data.labels = years.map((year) => String(year.age ?? year.year));
  const series = [
    years.map((year) => Number(year.portfolio)),
    years.map((year) => Number(year.target_primary)),
    years.map((year) => Number(year.target_conservative)),
  ];
  chart.data.datasets.forEach((dataset, index) => {
    dataset.data = series[index] ?? [];
  });
  unit = axisUnit(Math.max(0, ...series.flat()));
  const caption = chart.canvas
    .closest('[data-sim-chart]')
    ?.parentElement?.querySelector('[data-axis-unit]');
  if (caption) caption.textContent = axisCaption(projection.currency, unit);
  const portfolio = chart.data.datasets[0];
  if (portfolio) portfolio.pointRadius = years.map((year) => (year.index === targetIndex ? 5 : 0));
  chart.update('none');
}

function initSimulator(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-fire-sim]');
  const initial = root && readProjection(root);
  if (!root || !initial) return;

  const returnInput = root.querySelector<HTMLInputElement>('[data-sim-return]');
  const targetInput = root.querySelector<HTMLInputElement>('[data-sim-target]');
  const deployInput = root.querySelector<HTMLInputElement>('[data-sim-deploy]');
  const redirectInput = root.querySelector<HTMLInputElement>('[data-sim-redirect]');
  const trimInput = root.querySelector<HTMLInputElement>('[data-sim-trim]');
  const results = [...root.querySelectorAll<HTMLElement>('[data-sim-result]')];
  const announcer = root.querySelector<HTMLElement>('[data-sim-announce]');
  const status = root.querySelector<HTMLElement>('[data-sim-status]');
  const errorBox = root.querySelector<HTMLElement>('[data-sim-error]');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-sim-chart] canvas');
  const rows = document.querySelector('[data-sim-rows]');
  if (!returnInput || !targetInput || !trimInput || results.length === 0) return;

  const mode: SimulatorTargetMode = root.dataset.simTargetMode === 'years' ? 'years' : 'age';
  const range = {
    startDate: root.dataset.simStartDate ?? '',
    endDate: root.dataset.simEndDate ?? '',
  };
  const chart = canvas ? createChart(canvas, initial) : null;
  const formatter = attachAmountFormatter(trimInput, initial.currency);
  let projection = initial;
  let request: AbortController | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;

  const readControls = (): SimulatorControls => ({
    realReturnPct: Number(returnInput.value).toFixed(1),
    deployExcessCash: deployInput?.checked ?? false,
    redirectRolloffs: redirectInput?.checked ?? false,
    annualTrim: stripAmountFormatting(trimInput.value, initial.currency),
  });

  const render = (): void => {
    const target = Number(targetInput.value);
    const targetIndex = targetYearIndex(projection, mode, target);
    const readout = buildSimulatorReadout(projection, targetIndex);
    const targetText = targetValueText(mode, target);

    setText(root, '[data-sim-target-output]', targetText);
    targetInput.setAttribute('aria-valuetext', targetText);
    setText(root, '[data-sim-target-label]', readout.targetLabel);
    setText(root, '[data-sim-portfolio]', readout.portfolio);
    setText(root, '[data-sim-gap]', readout.gap);
    setText(root, '[data-sim-reaches-primary]', readout.reachesPrimary);
    setText(root, '[data-sim-reaches-conservative]', readout.reachesConservative);

    // The server rendered one row per projected year; only their text changes
    buildSimulatorRows(projection).forEach((row, index) => {
      const cells = rows?.children[index]?.children;
      if (!cells) return;
      // Same column order as the table: when, portfolio, first target, added, second target
      const values = [
        row.when,
        row.portfolio,
        row.targetPrimary,
        row.contribution,
        row.targetConservative,
      ];
      values.forEach((value, cell) => {
        const element = cells[cell];
        if (element && element.textContent !== value) element.textContent = value;
      });
    });

    if (chart) drawChart(chart, projection, targetIndex);

    // One polite announcement once the controls rest, not one per changed node
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      if (announcer)
        announcer.textContent = `${readout.targetLabel}: ${readout.portfolio}. ${readout.gap}`;
    }, ANNOUNCE_DELAY_MS);
  };

  const setBusy = (busy: boolean): void => {
    for (const result of results) result.setAttribute('aria-busy', String(busy));
    if (status) status.hidden = !busy;
  };

  const showError = (reason: string | null): void => {
    if (!errorBox) return;
    setText(
      errorBox,
      '[data-sim-error-detail]',
      reason === null ? '' : `Not updated, still showing the earlier figures. ${reason}`
    );
    errorBox.hidden = reason === null;
  };

  const load = async (): Promise<void> => {
    // A newer change makes the request in flight stale: drop it
    request?.abort();
    const controller = new AbortController();
    request = controller;
    setBusy(true);
    showError(null);
    try {
      const response = await csrfFetch(
        `${PROJECTION_ENDPOINT}?${projectionQuery(range, readControls())}`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      ).catch(() => null);
      if (controller.signal.aborted) return;
      const body = (await response?.json().catch(() => null)) as {
        success?: boolean;
        data?: FireProjectionResponse;
      } | null;
      if (controller.signal.aborted) return;
      if (!response?.ok || !body?.success || !body.data) {
        showError(describeReadFailure(response?.status ?? 0));
        return;
      }
      projection = body.data;
      render();
    } finally {
      if (request === controller) {
        request = null;
        setBusy(false);
      }
    }
  };

  const scheduleLoad = (): void => {
    clearTimeout(debounce);
    debounce = setTimeout(() => void load(), PROJECTION_DEBOUNCE_MS);
  };

  returnInput.addEventListener('input', () => {
    const value = Number(returnInput.value).toFixed(1);
    setText(root, '[data-sim-return-output]', `${value}%`);
    returnInput.setAttribute('aria-valuetext', `${value} percent a year after inflation`);
    scheduleLoad();
  });
  trimInput.addEventListener('input', scheduleLoad);
  deployInput?.addEventListener('change', () => void load());
  redirectInput?.addEventListener('change', () => void load());
  // The target only picks a row of the projection already loaded
  targetInput.addEventListener('input', render);
  root.querySelector('[data-sim-retry]')?.addEventListener('click', () => void load());

  const themeObserver = new MutationObserver(() => {
    if (!chart) return;
    applyTheme(chart);
    chart.update('none');
  });
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });

  signal.addEventListener('abort', () => {
    clearTimeout(debounce);
    clearTimeout(announceTimer);
    request?.abort();
    themeObserver.disconnect();
    formatter.cleanup();
    chart?.destroy();
  });

  render();
}

onPageReady(initSimulator);
