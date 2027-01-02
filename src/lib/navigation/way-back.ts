const PARENT_KEYS = {
  '/accounts': ['year', 'month', 'user_id', 'view', 'type', 'currency', 'categoryId', 'search'],
  '/budget': ['year', 'month'],
  '/reports': ['range', 'period', 'currency'],
} as const;

export type MenuPage = keyof typeof PARENT_KEYS;
type Query = URLSearchParams | string;
export interface ShownMonth {
  year: number;
  month: number;
  isCurrent: boolean;
}

const BACK_PARAM = 'back';

export function hrefWithQuery(path: string, query: Query): string {
  const search = new URLSearchParams(query).toString();
  return search ? `${path}?${search}` : path;
}

export function queryFor(page: MenuPage, query: Query): URLSearchParams {
  const keys: readonly string[] = PARENT_KEYS[page];
  return new URLSearchParams([...new URLSearchParams(query)].filter(([key]) => keys.includes(key)));
}

export function queryForMonth(
  page: MenuPage,
  query: Query,
  { year, month, isCurrent }: ShownMonth
): URLSearchParams {
  const next = queryFor(page, query);
  next.delete('year');
  next.delete('month');
  if (isCurrent) return next;
  return new URLSearchParams([['year', `${year}`], ['month', `${month}`], ...next]);
}

export function hrefWithWayBack(href: string, menuQuery: Query): string {
  const [path = '', own = ''] = href.split('?');
  const query = new URLSearchParams(own);
  const back = new URLSearchParams(menuQuery).toString();
  if (back) query.set(BACK_PARAM, back);
  return hrefWithQuery(path, query);
}

export function wayBackQuery(page: MenuPage, detailQuery: URLSearchParams): URLSearchParams {
  return queryFor(page, detailQuery.get(BACK_PARAM) ?? '');
}

export function accountHref(accountId: string, accountsQuery: Query = ''): string {
  const own = new URLSearchParams();
  const filters = queryFor('/accounts', accountsQuery);
  for (const key of ['year', 'month']) {
    const value = filters.get(key);
    if (value) own.set(key, value);
    filters.delete(key);
  }
  return hrefWithWayBack(hrefWithQuery(`/accounts/${accountId}`, own), filters);
}
