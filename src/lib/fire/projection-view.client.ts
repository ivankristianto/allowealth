import type { FireProjectionResponse } from '@/lib/contracts/fire-analytics';

const ANNOUNCE_DELAY_MS = 600;

export interface ProjectionView {
  render(projection: FireProjectionResponse): void;
  setBusy(busy: boolean): void;
  showError(reason: string | null): void;
}

export function setText(root: ParentNode, selector: string, text: string): void {
  const element = root.querySelector(selector);
  if (element && element.textContent !== text) element.textContent = text;
}

export function setRowTexts(rows: Element | null, values: readonly string[][]): void {
  values.forEach((cells, index) => {
    const row = rows?.children[index];
    cells.forEach((value, cell) => {
      const element = row?.children[cell];
      if (element && element.textContent !== value) element.textContent = value;
    });
  });
}

export function projectionStatus(root: HTMLElement, onRetry: () => void, signal: AbortSignal) {
  const status = root.querySelector<HTMLElement>('[data-sim-status]');
  const errorBox = root.querySelector<HTMLElement>('[data-sim-error]');
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  root.querySelector('[data-sim-retry]')?.addEventListener('click', onRetry, { signal });
  signal.addEventListener('abort', () => clearTimeout(announceTimer));

  return {
    setBusy(busy: boolean): void {
      for (const result of root.querySelectorAll('[data-sim-result]')) {
        result.setAttribute('aria-busy', String(busy));
      }
      if (status) status.hidden = !busy;
    },
    showError(reason: string | null): void {
      if (!errorBox) return;
      setText(
        errorBox,
        '[data-sim-error-detail]',
        reason === null ? '' : `Not updated, still showing the earlier figures. ${reason}`
      );
      errorBox.hidden = reason === null;
    },
    announce(text: string): void {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(
        () => setText(root, '[data-sim-announce]', text),
        ANNOUNCE_DELAY_MS
      );
    },
  };
}
