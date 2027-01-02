import { resolveBudgetAllocationOpenState } from '@/lib/utils/budget-summary';

/** The @5xl container width from which Budget Allocations opens and cannot be collapsed. */
const WIDE_THRESHOLD = 1024;

type ObserverConstructor = new (callback: ResizeObserverCallback) => ResizeObserver;

/** Opens Budget Allocations on wide containers and keeps the reader's choice until the width class changes. */
export function createBudgetAllocations(Observer: ObserverConstructor = ResizeObserver) {
  const observers = new Map<HTMLDetailsElement, ResizeObserver>();
  const wideStates = new WeakMap<HTMLDetailsElement, boolean>();

  function observe(details: HTMLDetailsElement): void {
    const container = details.closest('section')?.parentElement;
    if (!container) return;

    const observer = new Observer((entries) => {
      for (const entry of entries) {
        // A container being swapped out reports width 0; reading it as narrow would collapse the panel
        if (!details.isConnected || entry.contentRect.width === 0) continue;

        const isWide = entry.contentRect.width >= WIDE_THRESHOLD;
        const nextOpenState = resolveBudgetAllocationOpenState({
          previousIsWide: wideStates.get(details),
          isWide,
        });
        if (nextOpenState !== null) details.open = nextOpenState;
        wideStates.set(details, isWide);
      }
    });

    observer.observe(container);
    observers.set(details, observer);
  }

  /** Drops observers of panels that left the page and observes new ones. Safe to call repeatedly. */
  function sync(root: ParentNode = document): void {
    for (const [details, observer] of observers) {
      if (details.isConnected) continue;
      observer.disconnect();
      observers.delete(details);
    }
    root.querySelectorAll<HTMLDetailsElement>('[data-budget-allocations]').forEach((details) => {
      if (!observers.has(details)) observe(details);
    });
  }

  function cleanup(): void {
    observers.forEach((observer) => observer.disconnect());
    observers.clear();
  }

  return { sync, cleanup };
}
