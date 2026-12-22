import {
  isSameList,
  PAGINATION_STEPS,
  pageForStep,
  pageFromUrl,
  pageHref,
  type PageRange,
  type PaginationStep,
} from './pagination';
import { onPageHistoryPop } from './overlay-history.client';

const FALLBACK_STEP: Record<PaginationStep, PaginationStep> = {
  first: 'next',
  previous: 'next',
  next: 'previous',
  last: 'previous',
};

function stepOf(element: Element | null | undefined): PaginationStep | null {
  const value = element?.closest<HTMLElement>('[data-pagination-step]')?.dataset.paginationStep;
  return PAGINATION_STEPS.find((step) => step === value) ?? null;
}

export function renderedPageRange(root: ParentNode): PageRange | null {
  const control = root.querySelector<HTMLElement>('[data-pagination]');
  const page = Number(control?.dataset.currentPage);
  const totalPages = Number(control?.dataset.totalPages);
  return page > 0 && totalPages > 0 ? { page, totalPages } : null;
}

export function pageFromClick(
  event: MouseEvent,
  root: ParentNode,
  range: PageRange | null = renderedPageRange(root)
): number | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const step = stepOf(event.target as Element);
  if (!step) return null;
  event.preventDefault();
  return range && pageForStep(step, range);
}

function focusStep(root: ParentNode, step: PaginationStep): void {
  for (const candidate of [step, FALLBACK_STEP[step]]) {
    const control = root.querySelector<HTMLElement>(`[data-pagination-step="${candidate}"]`);
    if (!control || control.hasAttribute('disabled')) continue;
    control.focus({ preventScroll: true });
    return;
  }
}

export function holdPaginationFocus(root: ParentNode & Node): () => void {
  const focused = document.activeElement;
  const step = focused && root.contains(focused) ? stepOf(focused) : null;
  return () => {
    const active = document.activeElement;
    if (step && (!active || active === document.body)) focusStep(root, step);
  };
}

export function syncPaginationLinks(root: ParentNode): void {
  const range = renderedPageRange(root);
  if (!range) return;
  root.querySelectorAll<HTMLAnchorElement>('a[data-pagination-step]').forEach((link) => {
    const step = stepOf(link);
    const page = step && pageForStep(step, range);
    if (page) link.setAttribute('href', pageHref(new URL(window.location.href), page));
  });
}

interface PageHistoryOptions {
  currentUrl: () => URL;
  currentPage: () => number;
  show: (page: number) => void;
}

export function onPaginationHistory(options: PageHistoryOptions): () => void {
  return onPageHistoryPop((event, closeOverlay) => {
    const target = new URL(window.location.href);
    const page = pageFromUrl(target);
    if (page === options.currentPage() || !isSameList(options.currentUrl(), target)) return;
    event.stopImmediatePropagation();
    closeOverlay?.();
    options.show(page);
  });
}

let focusedStep: PaginationStep | null = null;

export function keepPaginationFocusAcrossNavigation(): void {
  document.addEventListener('astro:before-swap', () => {
    focusedStep = stepOf(document.activeElement);
  });
  document.addEventListener('astro:page-load', () => {
    if (focusedStep && document.activeElement === document.body) focusStep(document, focusedStep);
    focusedStep = null;
  });
}
