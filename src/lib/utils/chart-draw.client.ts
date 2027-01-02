import type { Chart, ChartType, Plugin } from 'chart.js';
import {
  drawWhenSeen,
  prefersReducedMotion,
  stopWatching,
} from '@/lib/animations/draw-on-view.client';
import { animationDuration } from '@/lib/tokens';

const easeOutCubic = (time: number) => 1 - (1 - time) ** 3;

type DrawnMeta = ReturnType<Chart['getDatasetMeta']>;

function clipToProgress(chart: Chart, meta: DrawnMeta, progress: number): void {
  const { ctx, chartArea, width, height } = chart;
  if (meta.type === 'doughnut') {
    const { x, y } = meta.data[0] ?? { x: width / 2, y: height / 2 };
    const start = -Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, Math.max(width, height), start, start + 2 * Math.PI * progress);
    ctx.closePath();
    ctx.clip();
  } else if (meta.type === 'line') {
    ctx.beginPath();
    ctx.rect(0, 0, chartArea.left + (width - chartArea.left) * progress, height);
    ctx.clip();
  } else if (meta.yScale) {
    const zero = meta.yScale.getPixelForValue(0);
    ctx.translate(0, zero);
    ctx.scale(1, progress);
    ctx.translate(0, -zero);
  }
}

export function chartAnimation(): false | { duration: 0 } {
  return prefersReducedMotion() ? false : { duration: 0 };
}

export function drawOnce<Type extends ChartType>(key: string): Plugin<Type> {
  let progress = 0;
  let frame = 0;

  return {
    id: 'draw-once',
    afterInit(chart) {
      const settle = () => {
        cancelAnimationFrame(frame);
        progress = 1;
        if (chart.options && prefersReducedMotion()) chart.options.animation = false;
        if (chart.chartArea) chart.update('none');
      };
      const play = () => {
        let start: number | undefined;
        const step = (now: number) => {
          start ??= now;
          const time = Math.min((now - start) / (animationDuration.slow * 1000), 1);
          progress = easeOutCubic(time);
          chart.draw();
          if (time < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      };
      drawWhenSeen(chart.canvas, { key, play, settle });
    },
    beforeDatasetDraw(chart, { meta }) {
      if (progress >= 1) return;
      chart.ctx.save();
      clipToProgress(chart as unknown as Chart, meta as unknown as DrawnMeta, progress);
    },
    afterDatasetDraw(chart) {
      if (progress < 1) chart.ctx.restore();
    },
    beforeDestroy(chart) {
      cancelAnimationFrame(frame);
      stopWatching(chart.canvas);
    },
  };
}
