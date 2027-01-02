import { LG_MEDIA_QUERY } from '@/lib/constants/breakpoints';
import { onPageReady } from '@/lib/page-lifecycle.client';
import {
  handleDockedPanelKey,
  keepInPlace,
  syncDisclosure,
} from '@/components/molecules/TransactionRowPanel.client';
import { listedCategoryRows, readCategoryRow } from './BudgetCategoryNav.client';
import { createCategoryDetails } from './CategoryDetails.client';

export const CATEGORY_PANEL_ID = 'budget-category-panel';

let details: ReturnType<typeof createCategoryDetails> | null = null;
let shownFigures = '';

const isDocked = () => window.matchMedia(LG_MEDIA_QUERY).matches;
const panel = () => document.querySelector<HTMLElement>('[data-category-panel]');
const pageCurrency = () =>
  document.querySelector<HTMLElement>('[data-budget-page]')?.dataset.currency ?? 'IDR';
const rowOf = (categoryId: string | undefined) =>
  listedCategoryRows().find((row) => row.dataset.categoryId === categoryId) ?? null;

function markRows(shown: HTMLElement | null): void {
  const docked = isDocked();
  document.querySelectorAll('[data-budget-table-row] [data-view-details]').forEach((row) => {
    if (docked) row.setAttribute('aria-expanded', String(row === shown));
    else row.removeAttribute('aria-expanded');
    syncDisclosure(row, docked ? CATEGORY_PANEL_ID : null);
  });
}

function fitToScreen(docked: HTMLElement): void {
  if (docked.hidden) return;
  const summary = document.querySelector<HTMLElement>('.budget-sticky-summary');
  const sticks = summary && getComputedStyle(summary).position === 'sticky';
  docked.style.setProperty(
    '--docked-panel-offset',
    sticks ? `calc(${summary.offsetHeight}px + 0.5rem)` : '0px'
  );
  const drop = docked.getBoundingClientRect().top - parseFloat(getComputedStyle(docked).top);
  docked.style.setProperty('--docked-panel-drop', `${Math.max(0, drop)}px`);
}

function show(
  docked: HTMLElement,
  row: HTMLElement,
  { focus = false, announce = false } = {}
): void {
  const category = readCategoryRow(row);
  const opening = docked.hidden;
  const topBefore = row.getBoundingClientRect().top;
  const hadContentFocus = docked
    .querySelector('[data-drilldown-content]')
    ?.contains(document.activeElement);
  if (opening) {
    details?.reset();
    docked.style.removeProperty('min-height');
  } else {
    docked.style.minHeight = `min(${docked.offsetHeight}px, var(--docked-panel-max-h))`;
  }
  markRows(row);
  docked.setAttribute('aria-label', category.categoryName);
  const edit = docked.querySelector<HTMLElement>('[data-category-panel-edit]');
  if (edit) {
    edit.dataset.budgetEditable = category.categoryId;
    edit.dataset.budgetRaw = category.budgetLimit ?? '0';
  }
  docked.hidden = false;
  shownFigures = JSON.stringify(category);
  details?.show({ ...category, currency: pageCurrency() });
  if (opening) keepInPlace(row, topBefore);
  fitToScreen(docked);
  const status = docked.querySelector('[data-category-panel-status]');
  if (status) status.textContent = announce ? category.categoryName : '';
  if (focus || hadContentFocus) docked.focus({ preventScroll: true });
}

function close(docked: HTMLElement, { returnFocus = true } = {}): void {
  if (docked.hidden) return;
  const row = rowOf(details?.current()?.categoryId);
  const topBefore = row?.getBoundingClientRect().top ?? 0;
  docked.hidden = true;
  details?.clear();
  markRows(null);
  if (!row) return;
  keepInPlace(row, topBefore);
  if (returnFocus) row.focus();
}

export function openCategoryPanel(row: HTMLElement): boolean {
  const docked = panel();
  if (!docked || !isDocked()) return false;
  if (!docked.hidden && details?.current()?.categoryId === row.dataset.categoryId) close(docked);
  else show(docked, row, { focus: true });
  return true;
}

export function syncCategoryPanel(): void {
  const docked = panel();
  if (!docked || docked.hidden) {
    markRows(null);
    return;
  }
  const row = rowOf(details?.current()?.categoryId);
  if (!row) {
    close(docked, { returnFocus: false });
    return;
  }
  fitToScreen(docked);
  if (JSON.stringify(readCategoryRow(row)) !== shownFigures) {
    show(docked, row);
    return;
  }
  markRows(row);
  details?.syncNav();
}

function handleKeydown(event: KeyboardEvent): void {
  const docked = panel();
  const host = docked?.closest('[data-category-panel-host]');
  if (!docked || docked.hidden || !host) return;
  const { target } = event;
  const triggers = listedCategoryRows();
  const onRowOrPanel =
    target instanceof HTMLElement && (triggers.includes(target) || docked.contains(target));
  if (onRowOrPanel) details?.handleArrowKey(event);
  handleDockedPanelKey(event, {
    panel: docked,
    host,
    triggers,
    shown: rowOf(details?.current()?.categoryId),
    show: (row, { announce }) => show(docked, row, { announce }),
    close: (options) => close(docked, options),
  });
}

export function initCategoryPanel(): void {
  onPageReady((signal) => {
    const docked = panel();
    if (!docked) return;
    details = createCategoryDetails(docked, {
      openCategory: ({ categoryId }) => {
        const row = rowOf(categoryId);
        if (!row) return;
        row.scrollIntoView({ block: 'nearest' });
        show(docked, row, { announce: true });
      },
    });
    signal.addEventListener('abort', () => details?.clear());
    docked
      .querySelector('[data-category-panel-close]')
      ?.addEventListener('click', () => close(docked));
    document.addEventListener('keydown', handleKeydown, { signal });
    const fit = () => fitToScreen(docked);
    window.addEventListener('resize', fit, { signal });
    document.addEventListener('scroll', fit, { capture: true, passive: true, signal });
    window.matchMedia(LG_MEDIA_QUERY).addEventListener(
      'change',
      ({ matches }) => {
        if (!matches) close(docked, { returnFocus: docked.contains(document.activeElement) });
        markRows(matches ? rowOf(details?.current()?.categoryId) : null);
      },
      { signal }
    );
    markRows(null);
  });
}
