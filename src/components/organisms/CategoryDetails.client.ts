import { getOrderedCategories } from './BudgetCategoryNav.client';
import { watchBars } from '@/lib/animations/draw-on-view.client';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { holdPaginationFocus, pageFromClick } from '@/lib/ui/pagination.client';

interface CategorySheetTemplate {
  categoryId: string;
  categoryName: string;
  templateId: string;
}

export interface CategoryTransactions {
  categoryId: string;
  categoryName: string;
  categoryIcon?: string;
  categoryColor?: string;
  categoryType?: 'income' | 'expense';
  userId?: string;
  spent: number | string;
  budgetLimit?: number | string | null;
  recurringTotal?: string | null;
  period: string;
  currency: string;
}

export type CategoryDrillDownData = CategorySheetTemplate | CategoryTransactions;

declare global {
  interface DocumentEventMap {
    'open-category-drilldown': CustomEvent<CategoryDrillDownData>;
  }
}

const PAGE_SIZE = 100;

const isTemplate = (data: CategoryDrillDownData): data is CategorySheetTemplate =>
  'templateId' in data;

function readTemplateHTML({ templateId }: CategorySheetTemplate): string {
  const template = document.getElementById(templateId);
  if (!template) throw new Error(`Missing category sheet template: ${templateId}`);
  return template.innerHTML;
}

function fetchDetailsHTML(
  data: CategoryTransactions,
  { limit, offset }: { limit: number; offset: number },
  signal: AbortSignal
): Promise<string> {
  const params: Record<string, string> = {
    categoryId: data.categoryId,
    categoryName: data.categoryName,
    categoryIcon: data.categoryIcon || 'tag',
    categoryColor: data.categoryColor || 'bg-surface-strong',
    spent: String(data.spent),
    period: data.period,
    range: data.period.includes('-') ? 'monthly' : 'yearly',
    currency: data.currency,
    limit: String(limit),
    offset: String(offset),
  };
  if (data.userId) params.user_id = data.userId;
  if (data.categoryType) params.categoryType = data.categoryType;
  if (data.budgetLimit != null) params.budgetLimit = String(data.budgetLimit);
  if (data.recurringTotal) params.recurringTotal = data.recurringTotal;
  return fetchPartial('/api/reports/category-drilldown', { params, signal });
}

export function createCategoryDetails(
  root: HTMLElement,
  { openCategory }: { openCategory: (data: CategoryTransactions) => void }
) {
  const part = <T extends HTMLElement = HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-${name}]`)!;
  const loading = part('drilldown-loading');
  const failure = part('drilldown-error');
  const failureName = part('drilldown-error-name');
  const retryButton = part<HTMLButtonElement>('drilldown-retry');
  const content = part('drilldown-content');
  const nav = part('drilldown-nav');
  const prevButton = part<HTMLButtonElement>('nav-prev');
  const nextButton = part<HTMLButtonElement>('nav-next');
  const counter = part('nav-counter');

  let data: CategoryDrillDownData | null = null;
  let request: AbortController | null = null;
  let limit = PAGE_SIZE;
  let offset = 0;

  const focusTitle = () => content.querySelector<HTMLElement>('[data-drilldown-title]')?.focus();

  function step(direction: -1 | 1): void {
    if (!data || isTemplate(data)) return;
    const current = data;
    const categories = getOrderedCategories();
    const index = categories.findIndex((c) => c.categoryId === current.categoryId);
    const target = index === -1 ? undefined : categories[index + direction];
    if (!target) return;
    openCategory({
      ...target,
      categoryColor: '',
      period: target.period || current.period,
      currency: current.currency,
      userId: current.userId,
      categoryType: current.categoryType,
    });
  }

  function syncNav(): void {
    const categories = getOrderedCategories();
    const index = categories.findIndex((c) => c.categoryId === data?.categoryId);
    nav.hidden = index === -1 || categories.length < 2;
    prevButton.disabled = index <= 0;
    nextButton.disabled = index === categories.length - 1;
    counter.textContent = `${index + 1} of ${categories.length}`;
  }

  function readPagination(): void {
    const shown = content.querySelector<HTMLElement>('[data-category-drilldown-content]');
    offset = Number.parseInt(shown?.dataset.drilldownOffset ?? '', 10) || 0;
    limit = Number.parseInt(shown?.dataset.drilldownLimit ?? '', 10) || limit;
  }

  async function load(nextOffset: number, restoreFocus?: () => void): Promise<void> {
    if (!data) return;
    offset = nextOffset;
    request?.abort();
    const controller = new AbortController();
    request = controller;

    const hasContent = !content.hidden;
    content.inert = hasContent;
    loading.hidden = hasContent;
    failure.hidden = true;

    try {
      const html = isTemplate(data)
        ? readTemplateHTML(data)
        : await fetchDetailsHTML(data, { limit, offset }, controller.signal);
      if (controller.signal.aborted) return;
      replaceWithSanitizedHtml(content, html);
      content.hidden = false;
      content.inert = false;
      watchBars(content, { drawVisible: true });
      readPagination();
      restoreFocus?.();
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Error fetching category drilldown:', error);
      failureName.textContent = data.categoryName;
      content.hidden = true;
      failure.hidden = false;
      if (root.contains(document.activeElement) || document.activeElement === document.body) {
        retryButton.focus();
      }
    } finally {
      if (request === controller) {
        loading.hidden = true;
        content.inert = false;
      }
    }
  }

  content.addEventListener('click', (event) => {
    const page = pageFromClick(event, content);
    if (page) void load((page - 1) * limit, holdPaginationFocus(content));
  });
  prevButton.addEventListener('click', () => step(-1));
  nextButton.addEventListener('click', () => step(1));
  retryButton.addEventListener('click', () => void load(offset, focusTitle));

  return {
    current: () => data,
    syncNav,
    show(next: CategoryDrillDownData, { focusTitle: takeFocus = false } = {}): void {
      data = next;
      limit = PAGE_SIZE;
      syncNav();
      void load(0, takeFocus ? focusTitle : undefined);
    },
    reset(): void {
      content.hidden = true;
    },
    clear(): void {
      data = null;
      request?.abort();
      request = null;
    },
    handleArrowKey(event: KeyboardEvent): void {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (document.activeElement?.matches('input, textarea, select')) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    },
  };
}
