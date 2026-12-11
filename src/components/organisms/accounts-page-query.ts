/** URL queries for the accounts page and its island reload; no DOM, so they test on their own. */

/** The page query for a month: the current month drops year and month, so it reads live balances. */
export function pageQueryFor(
  period: string,
  current: URLSearchParams,
  workspaceMonth: string
): URLSearchParams {
  const next = new URLSearchParams(current);
  if (period === workspaceMonth) {
    next.delete('year');
    next.delete('month');
  } else {
    const [year, month] = period.split('-');
    next.set('year', String(Number(year)));
    next.set('month', String(Number(month)));
  }
  return next;
}

/** The island request: the group owns `currency`, so the page's currency filter is renamed. */
export function requestQueryFor(pageQuery: URLSearchParams): URLSearchParams {
  const request = new URLSearchParams(pageQuery);
  const currency = request.get('currency');
  request.delete('currency');
  if (currency) request.set('account_currency', currency);
  return request;
}
