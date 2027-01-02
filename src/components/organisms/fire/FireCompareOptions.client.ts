import type { Plugin } from 'chart.js';
import type { FireProjectionResponse, WithdrawalRate } from '@/lib/contracts/fire-analytics';
import {
  buildCompareReadout,
  buildCompareRows,
  compareAnnouncement,
  enoughToStopWork,
  stopWorkValueText,
} from '@/lib/fire/compare-readout';
import { formatMoneyString } from '@/lib/fire/format';
import { createMoneyLineChart } from '@/lib/fire/money-line-chart.client';
import type { ComparisonControls } from '@/lib/fire/projection-query';
import {
  projectionStatus,
  setRowTexts,
  setText,
  type ProjectionView,
} from '@/lib/fire/projection-view.client';
import { targetYearIndex, type SimulatorTargetMode } from '@/lib/fire/simulator-readout';
import { getCssVar } from '@/lib/utils/chart-theme';

const LINE_COLORS = ['--color-accent', '--color-series-1', '--color-series-4', '--color-ink-muted'];
const LABEL_LINE_HEIGHT = 16;
const MARKER_RADIUS = 5;

interface AgeMarker {
  index: number;
  text: string;
  lines: number[];
}

export interface CompareView extends ProjectionView {
  controls(): ComparisonControls;
}

interface CompareSetup {
  projection: FireProjectionResponse;
  mode: SimulatorTargetMode;
  signal: AbortSignal;
  onDrag: () => void;
  onPick: () => void;
}

function ageMarkers({ years, comparison }: FireProjectionResponse): AgeMarker[] {
  const markers = new Map<number, AgeMarker>();
  [comparison.keep_saving, comparison.stop_saving, comparison.part_time].forEach(
    ({ index }, line) => {
      if (index === null) return;
      const year = years[index]!;
      const marker = markers.get(index) ?? {
        index,
        text: String(year.age ?? year.year),
        lines: [],
      };
      marker.lines.push(line);
      markers.set(index, marker);
    }
  );
  return [...markers.values()].sort((a, b) => a.index - b.index);
}

function drawLabels(current: () => FireProjectionResponse): Plugin<'line'> {
  return {
    id: 'compare-labels',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const { years, comparison } = current();
      const enough = enoughToStopWork(current());
      const ink = getCssVar('--color-ink');
      const paper = getCssVar('--color-surface');
      const placed: Array<{ left: number; right: number; y: number }> = [];

      const write = (text: string, x: number, y: number, weight: string) => {
        ctx.font = `${weight} 13px ${getCssVar('--font-sans')}`;
        const half = ctx.measureText(text).width / 2;
        const center = Math.min(Math.max(x, chartArea.left + half), chartArea.right - half);
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = paper;
        ctx.strokeText(text, center, y);
        ctx.fillStyle = ink;
        ctx.fillText(text, center, y);
      };

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const reachedEarly = (comparison.keep_saving.index ?? years.length) < years.length / 2;
      const labelYear = reachedEarly ? years.length - 1 : 0;
      write(
        'Enough to stop work',
        reachedEarly ? chartArea.right : chartArea.left,
        scales.y!.getPixelForValue(Number(enough[labelYear])) - 10,
        '400'
      );

      for (const { index, text, lines } of ageMarkers(current())) {
        const x = scales.x!.getPixelForValue(index);
        const y = scales.y!.getPixelForValue(Number(years[index]!.portfolio));
        lines.forEach((line, ring) => {
          const color = getCssVar(LINE_COLORS[line]!);
          ctx.beginPath();
          ctx.arc(x, y, MARKER_RADIUS + ring * 4, 0, 2 * Math.PI);
          ctx.lineWidth = 2;
          ctx.fillStyle = color;
          ctx.strokeStyle = ring === 0 ? paper : color;
          if (ring === 0) ctx.fill();
          ctx.stroke();
        });

        ctx.font = `700 13px ${getCssVar('--font-sans')}`;
        const half = ctx.measureText(text).width / 2 + 2;
        const isBelow = lines.length === 1 && lines[0] === 2 && y + 32 < chartArea.bottom;
        const direction = isBelow ? 1 : -1;
        let labelY = y + direction * (LABEL_LINE_HEIGHT + (lines.length - 1) * 4);
        const overlaps = () =>
          placed.some(
            (label) =>
              x - half < label.right &&
              x + half > label.left &&
              Math.abs(label.y - labelY) < LABEL_LINE_HEIGHT
          );
        while (overlaps()) labelY += direction * LABEL_LINE_HEIGHT;
        placed.push({ left: x - half, right: x + half, y: labelY });
        write(text, x, labelY, '700');
      }
      ctx.restore();
    },
  };
}

function chartSeries(projection: FireProjectionResponse): Array<Array<number | null>> {
  const { years, comparison } = projection;
  const keepSavingEnd = comparison.keep_saving.index ?? years.length;
  const branch = ({ index, portfolio }: FireProjectionResponse['comparison']['stop_saving']) =>
    years.map((year) => {
      const amount = index === null ? undefined : portfolio[year.index - index];
      return amount === undefined ? null : Number(amount);
    });
  return [
    years.map((year) => (year.index > keepSavingEnd ? null : Number(year.portfolio))),
    branch(comparison.stop_saving),
    branch(comparison.part_time),
    enoughToStopWork(projection).map(Number),
  ];
}

export function createCompareView(setup: CompareSetup): CompareView | null {
  const { mode, signal, onDrag, onPick } = setup;
  const root = document.querySelector<HTMLElement>('[data-fire-compare]');
  const stopInput = root?.querySelector<HTMLInputElement>('[data-compare-stop]');
  const incomeInput = root?.querySelector<HTMLInputElement>('[data-compare-income]');
  if (!root || !stopInput || !incomeInput) return null;

  let projection = setup.projection;
  const status = projectionStatus(root, onPick, signal);
  const canvas = root.querySelector<HTMLCanvasElement>('[data-compare-chart] canvas');
  const chart =
    canvas &&
    createMoneyLineChart({
      canvas,
      currency: projection.currency,
      datasets: [
        { label: 'Keep saving', borderWidth: 3, pointRadius: 0 },
        { label: 'Stop saving early', borderWidth: 3, borderDash: [8, 4], pointRadius: 0 },
        { label: 'Go part-time', borderWidth: 3, borderDash: [2, 4], pointRadius: 0 },
        {
          label: 'Enough to stop work',
          borderWidth: 1.5,
          borderDash: [6, 5],
          pointRadius: 0,
          stepped: true,
        },
      ],
      lineColors: () => LINE_COLORS.map(getCssVar),
      showLegend: false,
      headroom: '12%',
      plugins: [drawLabels(() => projection)],
    });
  signal.addEventListener('abort', () => chart?.destroy());

  const showControl = (input: HTMLInputElement, output: string, text: string): void => {
    setText(root, output, text);
    input.setAttribute('aria-valuetext', text);
  };
  stopInput.addEventListener(
    'input',
    () => {
      const text = stopWorkValueText(mode, Number(stopInput.value));
      showControl(stopInput, '[data-compare-stop-output]', text);
      onDrag();
    },
    { signal }
  );
  incomeInput.addEventListener(
    'input',
    () => {
      const text = `${formatMoneyString(incomeInput.value, projection.currency)} a month`;
      showControl(incomeInput, '[data-compare-income-output]', text);
      onDrag();
    },
    { signal }
  );
  for (const input of root.querySelectorAll('[data-compare-withdrawal]')) {
    input.addEventListener('change', onPick, { signal });
  }

  const plot = (): void => chart?.plot(projection.years, chartSeries(projection));
  plot();

  return {
    setBusy: status.setBusy,
    showError: status.showError,
    controls: () => ({
      stopWorkYears: targetYearIndex(projection, mode, Number(stopInput.value)),
      partTimeIncome: incomeInput.value,
      withdrawal: (root.querySelector<HTMLInputElement>('[data-compare-withdrawal]:checked')
        ?.value ?? 'primary') as WithdrawalRate,
    }),
    render(next) {
      projection = next;
      const readout = buildCompareReadout(projection);
      for (const option of readout) {
        const row = root.querySelector(`[data-compare-option="${option.key}"]`);
        if (!row) continue;
        setText(row, '[data-compare-when]', option.when);
        setText(row, '[data-compare-detail]', option.detail);
        row.querySelector('[data-compare-when]')?.toggleAttribute('data-reached', option.isReached);
      }
      setText(
        document,
        '[data-compare-return]',
        `${Number(projection.options.real_return_pct).toFixed(1)}%`
      );
      setRowTexts(
        document.querySelector('[data-compare-rows]'),
        buildCompareRows(projection).map((row) => [
          row.when,
          row.keepSaving,
          row.stopSaving,
          row.partTime,
          row.enough,
        ])
      );
      plot();
      status.announce(compareAnnouncement(readout));
    },
  };
}
