import { beforeAll, describe, expect, it } from 'bun:test';
import type { APIContext } from 'astro';
import { db, getActiveSchema } from '@/db';
import { buildTransactionParams } from '@/lib/api/transactionsApiClient';
import {
  narrowingFiltersFrom,
  writeTransactionListParams,
} from '@/lib/utils/transaction-filter-chips';
import { GET as exportCsv } from '@/pages/api/transactions/export';
import { GET as listTransactions } from '@/pages/api/transactions';

const WORKSPACE = 'ws-export';
const OTHER_WORKSPACE = 'ws-export-other';
const OWNER = 'user-export-owner';
const MEMBER = 'user-export-member';
const schema = getActiveSchema();

function contextFor(path: string, params: URLSearchParams): APIContext {
  const url = new URL(`http://localhost${path}?${params}`);
  return {
    url,
    request: new Request(url),
    locals: { user: { id: OWNER, workspaceId: WORKSPACE, role: 'admin' } },
  } as unknown as APIContext;
}

const exportWith = (query: string | URLSearchParams) =>
  exportCsv(
    contextFor('/api/transactions/export', new URLSearchParams(query))
  ) as Promise<Response>;

async function descriptionsInFile(response: Response): Promise<string[]> {
  const lines = (await response.text()).split('\n').slice(1);
  return lines.map((line) => line.split(',')[6]);
}

async function descriptionsInList(params: URLSearchParams): Promise<string[]> {
  const response = (await listTransactions(contextFor('/api/transactions', params))) as Response;
  const { data } = await response.json();
  return data.transactions.map((row: { description: string }) => row.description);
}

let sequence = 0;
function transaction(description: string, overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return {
    id: `tx-export-${sequence}`,
    workspace_id: WORKSPACE,
    created_by_user_id: MEMBER,
    category_id: 'cat-export-food',
    account_id: 'acc-export-wallet',
    type: 'expense' as const,
    amount: '10',
    currency: 'IDR',
    description,
    transaction_date: new Date('2026-12-15T00:00:00.000Z'),
    created_at: new Date(Date.UTC(2027, 0, 1, 0, 0, sequence)),
    ...overrides,
  };
}

beforeAll(async () => {
  await db.insert(schema.workspaces).values([
    { id: WORKSPACE, name: 'Export' },
    { id: OTHER_WORKSPACE, name: 'Other' },
  ]);
  await db.insert(schema.users).values(
    [
      { id: OWNER, workspace_id: WORKSPACE },
      { id: MEMBER, workspace_id: WORKSPACE },
      { id: 'user-export-other', workspace_id: OTHER_WORKSPACE },
    ].map((user) => ({
      ...user,
      email: `${user.id}@example.test`,
      name: user.id,
      role: 'admin' as const,
    }))
  );
  const category = (id: string, workspace_id = WORKSPACE, created_by_user_id = OWNER) => ({
    id,
    workspace_id,
    created_by_user_id,
    name: id,
    type: 'expense' as const,
  });
  await db
    .insert(schema.categories)
    .values([
      category('cat-export-food'),
      category('cat-export-travel'),
      category('cat-export-fun'),
      category('cat-export-other', OTHER_WORKSPACE, 'user-export-other'),
    ]);
  const account = (id: string, workspace_id = WORKSPACE, created_by_user_id = OWNER) => ({
    id,
    workspace_id,
    created_by_user_id,
    name: id,
    type: 'cash' as const,
    balance: '0',
    currency: 'IDR' as const,
  });
  await db
    .insert(schema.accounts)
    .values([
      account('acc-export-wallet'),
      account('acc-export-card'),
      account('acc-export-bank'),
      account('acc-export-other', OTHER_WORKSPACE, 'user-export-other'),
    ]);

  const matching = Array.from({ length: 30 }, (_, index) =>
    transaction(`lunch ${index}`, {
      category_id: index % 2 ? 'cat-export-food' : 'cat-export-travel',
      account_id: index % 3 ? 'acc-export-wallet' : 'acc-export-card',
    })
  );
  await db.insert(schema.transactions).values([
    ...matching,
    transaction('lunch first day', { transaction_date: new Date('2026-12-01T00:00:00.000Z') }),
    transaction('lunch last day', { transaction_date: new Date('2026-12-31T00:00:00.000Z') }),
    transaction('lunch last evening', { transaction_date: new Date('2026-12-31T20:00:00.000Z') }),
    transaction('lunch in November', { transaction_date: new Date('2026-11-30T00:00:00.000Z') }),
    transaction('lunch in January', { transaction_date: new Date('2027-01-01T00:00:00.000Z') }),
    transaction('lunch other category', { category_id: 'cat-export-fun' }),
    transaction('lunch other account', { account_id: 'acc-export-bank' }),
    transaction('lunch other member', { created_by_user_id: OWNER }),
    transaction('lunch deleted', { deleted_at: new Date('2026-12-16T00:00:00.000Z') }),
    transaction('dinner'),
    transaction('=1+1', { transaction_date: new Date('2026-10-05T00:00:00.000Z') }),
    transaction('evening walk\r=1+1', { transaction_date: new Date('2026-09-05T00:00:00.000Z') }),
    transaction('moved', {
      type: 'transfer',
      category_id: null,
      to_account_id: 'acc-export-bank',
      transaction_date: new Date('2026-10-06T00:00:00.000Z'),
    }),
  ]);
});

describe('GET /api/transactions/export', () => {
  it('holds the rows the filtered list shows, on all its pages', async () => {
    const address = new URLSearchParams({
      category_ids: 'cat-export-food,cat-export-travel',
      account_ids: 'acc-export-wallet,acc-export-card',
      user_id: MEMBER,
      search: 'lunch',
    });
    const filters = {
      ...narrowingFiltersFrom(address),
      type: 'expense',
      month: '12-2026',
    } as const;

    const list: string[] = [];
    for (const page of [1, 2]) {
      list.push(
        ...(await descriptionsInList(buildTransactionParams({ ...filters, currency: 'IDR', page })))
      );
    }
    const params = new URLSearchParams({ currency: 'IDR' });
    writeTransactionListParams(params, { ...filters, page: 1 });
    const response = await exportWith(params);

    expect(await descriptionsInFile(response)).toEqual(list);
    expect(list).toHaveLength(33);
    expect(list).toContain('lunch first day');
    expect(list).toContain('lunch last evening');
    expect(response.headers.get('X-Transaction-Count')).toBe('33');
  });

  it('keeps every type and date for a caller that sends no filter', async () => {
    const file = await descriptionsInFile(await exportWith(''));

    expect(file).toContain('moved');
    expect(file).toContain("'=1+1");
    expect(file).toHaveLength(42);
  });

  it('keeps a carriage return inside its cell', async () => {
    const file = await (await exportWith('search=evening walk')).text();

    expect(file).toContain('"evening walk\r=1+1"');
  });

  it('treats blank form fields as no filter', async () => {
    const response = await exportWith(
      'type=&category_id=&start_date=2026-10-05&end_date=2026-10-06'
    );

    expect(await descriptionsInFile(response)).toEqual(['moved', "'=1+1"]);
  });

  for (const [query, name] of [
    ['month=12-2026', 'transactions_2026-12.csv'],
    ['month=10-2026_12-2026', 'transactions_2026-10_to_2026-12.csv'],
    ['start_date=2026-12-05&end_date=2026-12-20', 'transactions_2026-12-05_to_2026-12-20.csv'],
    ['start_date=2026-12-05', 'transactions_from_2026-12-05.csv'],
    ['end_date=2026-12-20', 'transactions_until_2026-12-20.csv'],
  ]) {
    it(`names the file for ${query}`, async () => {
      expect((await exportWith(query)).headers.get('Content-Disposition')).toBe(
        `attachment; filename="${name}"`
      );
    });
  }

  for (const query of [
    'type=transfer',
    'type=expense&type=income',
    'payment_method_id=x',
    'page=2',
    'month=13-2026',
    'month=2026-12',
    'month=12-2026&start_date=2026-12-05',
    'month=12-0000',
    'start_date=1',
    'start_date=2026-2-28',
    'start_date=2026-02-31',
    'start_date=2026-02-31T00:00:00Z',
    'start_date=2026-13-01',
    'end_date=soon',
    'start_date=2026-12-20&end_date=2026-12-05',
    'currency=XXX',
    'currency=EUR',
    'category_ids=,',
    'category_id=cat-export-other',
    'category_ids=cat-export-food,cat-export-other',
    'account_id=acc-export-other',
    'account_ids=acc-export-wallet,missing',
    'user_id=user-export-other',
  ]) {
    it(`refuses ${query}`, async () => {
      const response = await exportWith(query);

      expect(response.status).toBe(400);
      expect((await response.json()).error.message).not.toBe('');
    });
  }
});
