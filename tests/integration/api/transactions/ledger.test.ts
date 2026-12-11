import { afterEach, beforeAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { accountService, transactionService, workspaceMetaService } from '@/services';
import { parsePartials } from '@/lib/islands/partials';

let GET: any;

const originals = {
  findAll: transactionService.findAll,
  count: transactionService.count,
  getDailyTotals: transactionService.getDailyTotals,
  getLedgerDailyTotals: transactionService.getLedgerDailyTotals,
  findByIdIncludingClosed: accountService.findByIdIncludingClosed,
  getWorkspaceCurrencies: workspaceMetaService.getWorkspaceCurrencies,
  getTimezone: workspaceMetaService.getTimezone,
};

const row = {
  id: 'tx-1',
  type: 'transfer',
  amount: '300.00',
  currency: 'USD',
  description: null,
  transaction_date: new Date(2026, 11, 4),
  category: null,
  account: { id: 'bank', name: 'Bank', type: 'bank_account' },
  toAccount: { id: 'loan', name: 'Loan', type: 'loan' },
};

function htmlContext(query: string) {
  const url = new URL(`http://localhost/api/transactions?_render=html&_partial=all&${query}`);
  return {
    url,
    request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
    locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' }, perf: undefined },
  } as any;
}

// bun cannot render .astro files, so each partial renders as the JSON of its props
async function renderedList(query: string) {
  const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
    async (_component: unknown, options?: { props?: unknown }) =>
      JSON.stringify(options?.props ?? {})
  );
  try {
    const response = await GET(htmlContext(query));
    if (response.status !== 200) return { status: response.status, list: undefined };
    return { status: response.status, list: JSON.parse(parsePartials(await response.text()).list) };
  } finally {
    renderToString.mockRestore();
  }
}

describe('GET /api/transactions ledger mode', () => {
  beforeAll(async () => {
    ({ GET } = await import('@/pages/api/transactions/index'));
  });

  beforeEach(() => {
    workspaceMetaService.getWorkspaceCurrencies = mock(async () => ({
      primary: 'USD',
      secondary: null,
    })) as any;
    workspaceMetaService.getTimezone = mock(async () => 'UTC') as any;
    transactionService.findAll = mock(async () => [row]) as any;
    transactionService.count = mock(async () => 1) as any;
    transactionService.getDailyTotals = mock(async () => []) as any;
    transactionService.getLedgerDailyTotals = mock(async () => [
      { date: new Date(2026, 11, 4), total: -300, count: 1 },
    ]) as any;
    accountService.findByIdIncludingClosed = mock(async (id: string) =>
      id === 'bank' ? { id: 'bank', currency: 'USD' } : null
    ) as any;
  });

  afterEach(() => {
    Object.assign(transactionService, {
      findAll: originals.findAll,
      count: originals.count,
      getDailyTotals: originals.getDailyTotals,
      getLedgerDailyTotals: originals.getLedgerDailyTotals,
    });
    accountService.findByIdIncludingClosed = originals.findByIdIncludingClosed;
    workspaceMetaService.getWorkspaceCurrencies = originals.getWorkspaceCurrencies;
    workspaceMetaService.getTimezone = originals.getTimezone;
  });

  it('lists every type for the account, with signed day nets in its currency', async () => {
    const { status, list } = await renderedList(
      'ledger_account_id=bank&start_date=2026-12-01&end_date=2026-12-31'
    );

    expect(status).toBe(200);
    const [filters] = (transactionService.findAll as any).mock.calls[0];
    expect(filters.ledger_account_id).toBe('bank');
    expect(filters.type).toBeUndefined();
    expect(transactionService.getDailyTotals).not.toHaveBeenCalled();
    expect(list.ledgerAccountId).toBe('bank');
    expect(list.currency).toBe('USD');
    expect(list.showAccount).toBe(false);
    expect(list.matching).toBeUndefined();
    expect(Object.values(list.dailyTotals)).toEqual([{ total: -300, count: 1 }]);
  });

  it('accepts type=transfer only in a ledger', async () => {
    await renderedList('ledger_account_id=bank&type=transfer');
    expect((transactionService.findAll as any).mock.calls[0][0].type).toBe('transfer');

    (transactionService.findAll as any).mockClear();
    await renderedList('type=transfer');
    expect((transactionService.findAll as any).mock.calls[0][0].type).toBeUndefined();
  });

  it('answers 404 for an account outside the workspace', async () => {
    const { status } = await renderedList('ledger_account_id=elsewhere');
    expect(status).toBe(404);
    expect(transactionService.findAll).not.toHaveBeenCalled();
  });
});
