export const HOME = '/dashboard';
export const PAGES_WITH_MONTHS = ['/transactions', '/accounts', '/budget'] as const;
export const ENTRY_TYPES = ['expense', 'income'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export interface SavedPages {
  currency: string;
  month: string;
  pages: Record<string, string>;
  entries: Record<string, string>;
}

export function pageKey(currency: string, address: string): string {
  const [path = '', query = ''] = address.split('?');
  const params = new URLSearchParams(query);
  params.sort();
  return `${currency} ${path}?${params}`;
}

export function transactionsAddress(type: EntryType, month: string, page = 1): string {
  const params = new URLSearchParams({ type });
  if (month) params.set('month', month);
  if (page > 1) params.set('page', String(page));
  return `/transactions?${params}`;
}

export function addressForPeriod(url: URL, period: string, savedMonth: string): string {
  if (url.pathname === '/transactions') {
    return transactionsAddress(entryTypeOf(url), period);
  }
  if (url.pathname === '/accounts' && period === savedMonth) return url.pathname;
  const [year, month] = period.split('-').map(Number);
  return `${url.pathname}?year=${year}&month=${month}`;
}

export function entryTypeOf(url: URL): EntryType {
  return url.searchParams.get('type') === 'income' ? 'income' : 'expense';
}
