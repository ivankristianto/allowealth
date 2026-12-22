export const PAGINATION_STEPS = ['first', 'previous', 'next', 'last'] as const;
export type PaginationStep = (typeof PAGINATION_STEPS)[number];

export interface PageRange {
  page: number;
  totalPages: number;
}

export function pageForStep(step: PaginationStep, { page, totalPages }: PageRange): number | null {
  if (step === 'first' || step === 'previous') {
    if (page <= 1) return null;
    return step === 'first' ? 1 : Math.max(1, Math.min(page - 1, totalPages));
  }
  if (page >= totalPages) return null;
  return step === 'last' ? totalPages : page + 1;
}

export function pageHref(url: URL, page: number): string {
  const target = new URL(url);
  if (page > 1) target.searchParams.set('page', String(page));
  else target.searchParams.delete('page');
  return `${target.pathname}${target.search}`;
}

export function isSameList(a: URL, b: URL): boolean {
  const list = (url: URL) => {
    const params = new URLSearchParams(url.search);
    params.delete('page');
    params.sort();
    return `${url.pathname}?${params}`;
  };
  return list(a) === list(b);
}

export function pageFromUrl(url: URL): number {
  const page = Number.parseInt(url.searchParams.get('page') ?? '', 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}
