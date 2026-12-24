import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import * as drawOnView from '@/lib/animations/draw-on-view.client';
import { animationDuration } from '@/lib/tokens';
import { drawOnce } from './chart-draw.client';

type Hook = (chart: unknown, args?: unknown) => void;

describe('drawOnce', () => {
  const saved = {
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  let drawing: drawOnView.Drawing;
  let nextFrame: FrameRequestCallback | null;
  let stopped: unknown[];
  let scales: number[];
  let restoreSpies: () => void;

  const ctx = {
    save: mock(),
    restore: mock(),
    translate: mock(),
    scale: (_x: number, y: number) => scales.push(y),
  };
  const meta = { type: 'bar', yScale: { getPixelForValue: () => 100 } };
  const chart = { ctx, canvas: {}, options: {}, chartArea: {}, draw: mock(), update: mock() };

  function start() {
    const { afterInit, beforeDatasetDraw, beforeDestroy } = drawOnce('sample') as unknown as Record<
      string,
      Hook
    >;
    afterInit!(chart);
    const drawnShare = () => {
      scales = [];
      beforeDatasetDraw!(chart, { meta });
      return scales[0] ?? 1;
    };
    return { drawnShare, destroy: () => beforeDestroy!(chart) };
  }

  beforeEach(() => {
    nextFrame = null;
    globalThis.requestAnimationFrame = (callback) => {
      nextFrame = callback;
      return 1;
    };
    globalThis.cancelAnimationFrame = () => {
      nextFrame = null;
    };
    stopped = [];
    const watch = spyOn(drawOnView, 'drawWhenSeen');
    const stop = spyOn(drawOnView, 'stopWatching');
    const reduced = spyOn(drawOnView, 'prefersReducedMotion');
    restoreSpies = () => [watch, stop, reduced].forEach((spy) => spy.mockRestore());
    watch.mockImplementation((_, value) => {
      drawing = value;
    });
    stop.mockImplementation((element) => {
      stopped.push(element);
    });
    reduced.mockReturnValue(false);
  });

  afterEach(() => {
    restoreSpies();
    Object.assign(globalThis, saved);
  });

  it('grows from nothing to the full chart, then stops', () => {
    const { drawnShare } = start();
    expect(drawnShare()).toBe(0);
    drawing.play();
    nextFrame!(1000);
    nextFrame!(1000 + animationDuration.slow * 500);
    expect(drawnShare()).toBeGreaterThan(0.5);
    const lastFrame = nextFrame!;
    nextFrame = null;
    lastFrame(1000 + animationDuration.slow * 1000);
    expect(drawnShare()).toBe(1);
    expect(nextFrame).toBeNull();
  });

  it('shows the full chart when settled halfway, and stops when destroyed', () => {
    const { drawnShare, destroy } = start();
    drawing.play();
    nextFrame!(1000);
    drawing.settle();
    expect(drawnShare()).toBe(1);
    expect(nextFrame).toBeNull();
    destroy();
    expect(stopped).toEqual([chart.canvas]);
  });

  it('keeps the timing of the CSS bars', async () => {
    const css = await Bun.file('src/styles/tokens.css').text();
    expect(css).toContain(`--anim-duration-draw: ${animationDuration.slow}s;`);
    expect(css).toContain('--anim-easing-draw: cubic-bezier(0.215, 0.61, 0.355, 1);');
  });
});
