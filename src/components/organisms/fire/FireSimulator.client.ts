/**
 * FIRE simulator controls. The projection is computed on the server: a control change asks
 * GET /api/reports/fire/projection for a new one. This script only formats and draws it.
 */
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
import { createMoneyLineChart } from '@/lib/fire/money-line-chart.client';
import {
  projectionStatus,
  setRowTexts,
  setText,
  type ProjectionView,
} from '@/lib/fire/projection-view.client';
import { describeReadFailure } from '@/lib/fire/settings-request.client';
import { attachAmountFormatter, stripAmountFormatting } from '@/lib/formatting/amount-input';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { getCssVar } from '@/lib/utils/chart-theme';
import { createCompareView } from './FireCompareOptions.client';

function readProjection(root: HTMLElement): FireProjectionResponse | null {
  try {
    return JSON.parse(root.dataset.simProjection ?? '') as FireProjectionResponse;
  } catch {
    return null;
  }
}

function createSimulatorChart(canvas: HTMLCanvasElement, projection: FireProjectionResponse) {
  const { currency, target_multiples: multiples } = projection;
  return createMoneyLineChart({
    canvas,
    currency,
    datasets: [
      { label: 'Projected portfolio', borderWidth: 2.5, tension: 0.2, pointRadius: 0 },
      {
        label: `${multiples.primary}x target`,
        borderWidth: 1.5,
        borderDash: [7, 4],
        pointRadius: 0,
        stepped: true,
      },
      {
        label: `${multiples.conservative}x target`,
        borderWidth: 1.5,
        borderDash: [2, 4],
        pointRadius: 0,
        stepped: true,
      },
    ],
    lineColors: () => ['--color-accent', '--color-ink-muted', '--color-ink-muted'].map(getCssVar),
    showLegend: true,
  });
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
  const canvas = root.querySelector<HTMLCanvasElement>('[data-sim-chart] canvas');
  const rows = document.querySelector('[data-sim-rows]');
  if (!returnInput || !targetInput || !trimInput) return;

  const mode: SimulatorTargetMode = root.dataset.simTargetMode === 'years' ? 'years' : 'age';
  const range = {
    startDate: root.dataset.simStartDate ?? '',
    endDate: root.dataset.simEndDate ?? '',
  };
  const chart = canvas && createSimulatorChart(canvas, initial);
  const formatter = attachAmountFormatter(trimInput, initial.currency);
  const status = projectionStatus(root, () => void load(), signal);
  let projection = initial;
  let request: AbortController | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;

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
    setRowTexts(
      rows,
      buildSimulatorRows(projection).map((row) => [
        row.when,
        row.portfolio,
        row.targetPrimary,
        row.contribution,
        row.targetConservative,
      ])
    );

    if (chart) {
      const { years } = projection;
      const portfolio = chart.chart.data.datasets[0];
      if (portfolio) {
        portfolio.pointRadius = years.map((year) => (year.index === targetIndex ? 5 : 0));
      }
      chart.plot(years, [
        years.map((year) => Number(year.portfolio)),
        years.map((year) => Number(year.target_primary)),
        years.map((year) => Number(year.target_conservative)),
      ]);
    }
    status.announce(`${readout.targetLabel}: ${readout.portfolio}. ${readout.gap}`);
  };

  const simulator: ProjectionView = {
    render,
    setBusy: status.setBusy,
    showError: status.showError,
  };
  const changed = new Set<ProjectionView>();
  const loading = new Set<ProjectionView>();

  const load = async (): Promise<void> => {
    clearTimeout(debounce);
    for (const view of changed) loading.add(view);
    changed.clear();
    request?.abort();
    const controller = new AbortController();
    request = controller;
    for (const view of loading) {
      view.setBusy(true);
      view.showError(null);
    }
    try {
      const response = await csrfFetch(
        `${PROJECTION_ENDPOINT}?${projectionQuery(range, readControls(), compare?.controls())}`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      ).catch(() => null);
      if (controller.signal.aborted) return;
      const body = (await response?.json().catch(() => null)) as {
        success?: boolean;
        data?: FireProjectionResponse;
      } | null;
      if (controller.signal.aborted) return;
      if (!response?.ok || !body?.success || !body.data) {
        for (const view of loading) view.showError(describeReadFailure(response?.status ?? 0));
        return;
      }
      projection = body.data;
      simulator.render(projection);
      compare?.render(projection);
      for (const view of loading) view.setBusy(false);
      loading.clear();
    } finally {
      if (request === controller) {
        request = null;
        for (const view of loading) view.setBusy(false);
      }
    }
  };

  const markChanged = (...views: Array<ProjectionView | null>): void => {
    for (const view of views) if (view) changed.add(view);
  };
  const scheduleLoad = (): void => {
    clearTimeout(debounce);
    debounce = setTimeout(() => void load(), PROJECTION_DEBOUNCE_MS);
  };
  const compare = createCompareView({
    projection: initial,
    mode,
    signal,
    onDrag: () => {
      markChanged(compare);
      scheduleLoad();
    },
    onPick: () => {
      markChanged(compare);
      void load();
    },
  });
  const onDrag = (): void => {
    markChanged(simulator, compare);
    scheduleLoad();
  };
  const onSwitch = (): void => {
    markChanged(simulator, compare);
    void load();
  };

  returnInput.addEventListener('input', () => {
    const value = Number(returnInput.value).toFixed(1);
    setText(root, '[data-sim-return-output]', `${value}%`);
    returnInput.setAttribute('aria-valuetext', `${value} percent a year after inflation`);
    onDrag();
  });
  trimInput.addEventListener('input', onDrag);
  deployInput?.addEventListener('change', onSwitch);
  redirectInput?.addEventListener('change', onSwitch);
  targetInput.addEventListener('input', render);

  signal.addEventListener('abort', () => {
    clearTimeout(debounce);
    request?.abort();
    formatter.cleanup();
    chart?.destroy();
  });

  render();
}

onPageReady(initSimulator);
