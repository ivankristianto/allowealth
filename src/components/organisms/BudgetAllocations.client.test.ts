import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { createBudgetAllocations } from './BudgetAllocations.client';

class FakeObserver {
  static all: FakeObserver[] = [];
  target: Element | null = null;
  disconnected = false;

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeObserver.all.push(this);
  }

  observe(target: Element): void {
    this.target = target;
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  resize(width: number): void {
    if (this.disconnected || !this.target) return;
    const entry = { target: this.target, contentRect: { width } } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }
}

const summaryHtml = `
  <div class="@container" data-summary-root>
    <section><details data-budget-allocations><summary>Budget Allocations</summary></details></section>
  </div>`;

describe('createBudgetAllocations', () => {
  let win: Window;
  let container: HTMLElement;

  const details = () =>
    container.querySelector('[data-budget-allocations]') as unknown as HTMLDetailsElement;
  const observerFor = (root: Element | null) => FakeObserver.all.find((o) => o.target === root);

  beforeEach(() => {
    FakeObserver.all = [];
    win = new Window({ url: 'http://localhost/reports/expenses' });
    container = win.document.createElement('div') as unknown as HTMLElement;
    container.innerHTML = summaryHtml;
    win.document.body.appendChild(container as never);
  });

  afterEach(async () => {
    await win.happyDOM.close();
  });

  it('opens on a wide container and stays closed on a narrow one', () => {
    const allocations = createBudgetAllocations(FakeObserver);
    allocations.sync(container);

    observerFor(container.querySelector('[data-summary-root]'))?.resize(1200);
    expect(details().open).toBe(true);

    container.innerHTML = summaryHtml;
    allocations.sync(container);
    observerFor(container.querySelector('[data-summary-root]'))?.resize(700);
    expect(details().open).toBe(false);
  });

  // https://github.com/ivankristianto/allowealth/issues/519
  it('opens the new panel after a summary swap followed by page-load and reinit', () => {
    const allocations = createBudgetAllocations(FakeObserver);
    allocations.sync(container);
    const oldRoot = container.querySelector('[data-summary-root]');
    observerFor(oldRoot)?.resize(1200);

    container.innerHTML = summaryHtml;
    // The detached container reports width 0 before its observer is dropped
    observerFor(oldRoot)?.resize(0);
    allocations.sync(container); // astro:page-load from the selector refresh
    allocations.sync(container); // budget-summary:reinit from the summary refresh

    const newObserver = observerFor(container.querySelector('[data-summary-root]'));
    expect(newObserver?.disconnected).toBe(false);
    expect(observerFor(oldRoot)?.disconnected).toBe(true);

    newObserver?.resize(1200);
    expect(details().open).toBe(true);
  });

  it('keeps a reader toggle while the width class stays the same', () => {
    const allocations = createBudgetAllocations(FakeObserver);
    allocations.sync(container);
    const observer = observerFor(container.querySelector('[data-summary-root]'));

    observer?.resize(700);
    details().open = true;
    observer?.resize(720);
    allocations.sync(container);
    expect(details().open).toBe(true);

    observer?.resize(1200);
    observer?.resize(700);
    expect(details().open).toBe(false);
  });

  it('disconnects every observer on cleanup', () => {
    const allocations = createBudgetAllocations(FakeObserver);
    allocations.sync(container);
    allocations.cleanup();
    expect(FakeObserver.all.every((o) => o.disconnected)).toBe(true);
  });
});
