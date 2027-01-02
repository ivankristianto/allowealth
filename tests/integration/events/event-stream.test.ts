import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import type { APIRoute } from 'astro';
import { db } from '@/db';
import { accountHistory, accounts, categories, users, workspaces } from '@/db/schema';
import { resetCacheManager } from '@/lib/cache';
import {
  recordOutcome,
  runInRequestScope,
  runInToolScope,
  startEventStream,
  stopEventStream,
} from '@/lib/events';
import { OTHER_TOOL_OPERATION, toolOperationOf } from '@/lib/events/operations';
import { setTestEnv } from '@/lib/env';
import { createLogger } from '@/lib/logger';
import { registerTools } from '@mcp-server/tools/index';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { appPasswordAuthentication } from '@/middleware/app-password';
import { McpAppPasswordService } from '@/services/mcp-app-password.service';

const WORKSPACE_ID = 'events-workspace';
const USER_ID = 'events-user-id';
const BANK = 'events-bank-id';
const SAVINGS = 'events-savings-id';
const FOOD = 'events-food-id';
const TODAY = new Date().toISOString().slice(0, 10);
const TOMORROW = new Date(Date.now() + 86_400_000);
const LAST_MONTH = new Date(Date.now() - 40 * 86_400_000);

const PRIVATE = {
  amount: '918273.64',
  balance: '7364518',
  accountName: 'Zanzimark',
  categoryName: 'Bandicoot',
  description: 'wombatnote',
  search: 'quokkasearch',
  email: 'numbat@leak.example',
  ip: '203.0.113.77',
  token: 'aw_pat_potoroo0123456789',
  cookie: 'bettongsession',
};

type Attributes = Record<string, unknown>;
interface SentEvent {
  name: string;
  attributes: Attributes;
}

const sent: string[] = [];
let receiver: ReturnType<typeof Bun.serve>;
let routes: Record<string, APIRoute>;
let appPassword: string;
let mcpPassword: string;
const { log: consoleLog, warn: consoleWarn } = console;

function events(name: string): SentEvent[] {
  return sent
    .flatMap((body) => JSON.parse(body).resourceLogs[0].scopeLogs[0].logRecords)
    .filter((record) => record.eventName === name)
    .map((record) => ({
      name,
      attributes: Object.fromEntries(
        record.attributes.map(({ key, value }: { key: string; value: Attributes }) => [
          key,
          Object.values(value)[0],
        ])
      ),
    }));
}

const only = (name: string) => {
  const found = events(name);
  expect(found).toHaveLength(1);
  return found[0].attributes;
};

interface CallOptions {
  body?: unknown;
  id?: string;
  query?: string;
  bearer?: string;
  headers?: Record<string, string>;
}

async function call(route: string, { body, id, query = '', bearer, headers }: CallOptions = {}) {
  const [method, pattern] = route.split(' ');
  const url = new URL(`http://localhost${pattern.replace('[id]', id ?? '')}${query}`);
  const request = new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: `session=${PRIVATE.cookie}`,
      'X-Forwarded-For': PRIVATE.ip,
      ...(bearer && { Authorization: `Bearer ${bearer}` }),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const user = { id: USER_ID, workspaceId: WORKSPACE_ID, role: 'admin', email: PRIVATE.email };
  const context = {
    url,
    request,
    params: { id },
    locals: bearer ? {} : { user },
    routePattern: pattern,
    isPrerendered: false,
  } as never;
  const answer = async () => (await routes[route](context)) as Response;
  return runInRequestScope(
    context,
    async () => (await appPasswordAuthentication(context, answer)) as Response
  );
}

const flush = () => stopEventStream();

const callTool = (name: unknown, args: Record<string, unknown> = {}, bearer = mcpPassword) =>
  call('POST /api/mcp', {
    bearer,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });

const toolExpense = (changes: Record<string, unknown> = {}) => ({
  amount: Number(PRIVATE.amount),
  currency: 'IDR',
  category_name: PRIVATE.categoryName,
  account_name: PRIVATE.accountName,
  description: PRIVATE.description,
  ...changes,
});

const transfer = (changes: Record<string, unknown> = {}) => ({
  type: 'transfer',
  amount: PRIVATE.amount,
  currency: 'IDR',
  account_id: BANK,
  to_account_id: SAVINGS,
  transaction_date: TODAY,
  description: PRIVATE.description,
  ...changes,
});

const expense = (changes: Record<string, unknown> = {}) => ({
  type: 'expense',
  amount: PRIVATE.amount,
  currency: 'IDR',
  account_id: BANK,
  category_id: FOOD,
  transaction_date: TODAY,
  description: PRIVATE.description,
  ...changes,
});

beforeAll(async () => {
  receiver = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      sent.push(await request.text());
      return Response.json({});
    },
  });
  const transactionsRoute = await import('@/pages/api/transactions/index');
  const transactionRoute = await import('@/pages/api/transactions/[id]');
  routes = {
    'GET /api/transactions': transactionsRoute.GET,
    'POST /api/transactions': transactionsRoute.POST,
    'PUT /api/transactions/[id]': transactionRoute.PUT,
    'DELETE /api/transactions/[id]': transactionRoute.DELETE,
    'POST /api/transactions/bulk': (await import('@/pages/api/transactions/bulk')).POST,
    'POST /api/accounts/transfer': (await import('@/pages/api/accounts/transfer')).POST,
    'PUT /api/accounts/transfer/[id]': (await import('@/pages/api/accounts/transfer/[id]')).PUT,
    'POST /api/accounts/[id]/balance': (await import('@/pages/api/accounts/[id]/balance')).POST,
    'GET /api/accounts': (await import('@/pages/api/accounts/index')).GET,
    'POST /api/mcp': (await import('@/pages/api/mcp')).POST,
    'GET /api/auth/callback/google': (await import('@/pages/api/auth/[...all]')).GET,
    'GET /broken': () => {
      throw new Error(`${PRIVATE.accountName} ${PRIVATE.amount}`);
    },
    'GET /noisy': () => {
      const log = createLogger('noisy');
      log.info('not sent');
      log.warn(`slow for ${PRIVATE.email}`, { account: PRIVATE.accountName });
      log.error('failed', { error: new TypeError(PRIVATE.description) });
      return new Response('done');
    },
  };
});

afterAll(() => receiver.stop(true));

beforeEach(async () => {
  console.log = console.warn = () => {};
  resetCacheManager();
  clearRateLimitStore();
  await db.insert(workspaces).values({ id: WORKSPACE_ID, name: 'Events', status: 'active' });
  await db.insert(users).values({
    id: USER_ID,
    workspace_id: WORKSPACE_ID,
    email: PRIVATE.email,
    name: 'Owner',
    role: 'admin',
  });
  for (const id of [BANK, SAVINGS]) {
    await db.insert(accounts).values({
      id,
      workspace_id: WORKSPACE_ID,
      created_by_user_id: USER_ID,
      name: PRIVATE.accountName,
      type: 'bank_account',
      balance: PRIVATE.balance,
      currency: 'IDR',
    });
    await db.insert(accountHistory).values({
      id: `${id}-opening`,
      account_id: id,
      balance: PRIVATE.balance,
      recorded_at: LAST_MONTH,
    });
  }
  await db.insert(categories).values({
    id: FOOD,
    workspace_id: WORKSPACE_ID,
    created_by_user_id: USER_ID,
    name: PRIVATE.categoryName,
    type: 'expense',
    currency: 'IDR',
  });
  ({ token: appPassword } = await new McpAppPasswordService(db).create({
    userId: USER_ID,
    name: `Bot ${PRIVATE.email}`,
    permissions: ['transactions:create'],
    expiry: '30',
  }));
  ({ token: mcpPassword } = await new McpAppPasswordService(db).create({
    userId: USER_ID,
    name: 'Agent',
    permissions: ['transactions:create', 'transactions:read', 'accounts:read'],
    expiry: '30',
  }));
  sent.length = 0;
  setTestEnv({
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `http://127.0.0.1:${receiver.port}/v1/logs`,
    OTEL_EXPORTER_OTLP_HEADERS: `Authorization=${PRIVATE.token}`,
    BETTER_AUTH_SECRET: 'test-secret-for-event-stream-0123456789abcdef',
  });
  await stopEventStream();
  startEventStream();
});

afterEach(async () => {
  Object.assign(console, { log: consoleLog, warn: consoleWarn });
  await stopEventStream();
  setTestEnv(null);
  await db.run(sql`DROP TRIGGER IF EXISTS events_refuse_insert`);
  await db.run(sql`DELETE FROM audit_logs WHERE workspace_id = ${WORKSPACE_ID}`);
  await db.run(sql`DELETE FROM account_history WHERE account_id IN (${BANK}, ${SAVINGS})`);
  await db.run(sql`DELETE FROM transactions WHERE workspace_id = ${WORKSPACE_ID}`);
  await db.run(sql`DELETE FROM accounts WHERE workspace_id = ${WORKSPACE_ID}`);
  await db.run(sql`DELETE FROM budget_categories WHERE workspace_id = ${WORKSPACE_ID}`);
  await db.run(sql`DELETE FROM mcp_app_passwords WHERE user_id = ${USER_ID}`);
  await db.run(sql`DELETE FROM users WHERE id = ${USER_ID}`);
  await db.run(sql`DELETE FROM workspaces WHERE id = ${WORKSPACE_ID}`);
});

async function refuseInserts() {
  await db.run(
    sql.raw(`CREATE TRIGGER events_refuse_insert BEFORE INSERT ON transactions
      BEGIN SELECT RAISE(ABORT, '${PRIVATE.accountName} ${PRIVATE.amount}'); END`)
  );
}

describe('request events', () => {
  test('one request ID links the response, the request, the operation and the error', async () => {
    await refuseInserts();

    const response = await call('POST /api/transactions', { body: expense() });
    await flush();

    expect(response.status).toBe(500);
    const requestId = response.headers.get('X-Request-Id');
    expect(requestId).toMatch(/^[0-9a-f]{32}$/);
    expect(only('http.request')).toMatchObject({
      'allowealth.request_id': requestId,
      'allowealth.workspace_id': WORKSPACE_ID,
      'allowealth.user_id': USER_ID,
      'allowealth.actor.type': 'session',
      'http.request.method': 'POST',
      'http.route': '/api/transactions',
      'http.response.status_code': '500',
      'allowealth.response_kind': 'api',
    });
    expect(only('operation.failed')).toMatchObject({
      'allowealth.request_id': requestId,
      'allowealth.operation': 'transaction.create',
      'allowealth.error.id': expect.stringMatching(/^[0-9a-f]{8}$/),
    });
    expect(events('operation.completed')).toEqual([]);
  });

  test('uses the trace ID of a valid traceparent and ignores anything else', async () => {
    const trace = '4bf92f3577b34da6a3ce929d0e0e4736';
    const traced = await call('GET /noisy', {
      headers: { traceparent: `00-${trace}-00f067aa0ba902b7-01` },
    });
    const untraced = await call('GET /noisy', {
      headers: { traceparent: PRIVATE.accountName, 'X-Request-Id': PRIVATE.accountName },
    });

    expect(traced.headers.get('X-Request-Id')).toBe(trace);
    expect(untraced.headers.get('X-Request-Id')).toMatch(/^[0-9a-f]{32}$/);
  });

  test('answers 500 with a request ID when a route throws', async () => {
    const response = await call('GET /broken');
    await flush();

    expect(response.status).toBe(500);
    expect(only('operation.failed')).toMatchObject({
      'allowealth.request_id': response.headers.get('X-Request-Id'),
      'error.type': 'Error',
      'http.route': '/broken',
    });
  });

  test('sends warnings and errors from the server log, without their text', async () => {
    await call('GET /noisy');
    await flush();

    const logs = events('app.log').map(({ attributes }) => attributes);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ 'allowealth.log.tag': 'noisy', 'http.route': '/noisy' });
    expect(logs[0]['allowealth.log.location']).toMatch(/^src\/(?!lib\/(?:logger|events)).+:\d+$/);
    expect(logs[1]).toMatchObject({ 'error.type': 'TypeError' });
  });
});

describe('operation events', () => {
  test('a transfer whose balances did not move says so', async () => {
    await db.run(
      sql`UPDATE account_history SET recorded_at = ${Math.floor(Date.now() / 1000)} WHERE account_id = ${BANK}`
    );

    await call('POST /api/transactions', { body: transfer() });
    await flush();

    expect(only('operation.completed')).toMatchObject({
      'allowealth.operation': 'transaction.create',
      'allowealth.entity.type': 'transfer',
      'allowealth.effect.transaction_created': true,
      'allowealth.effect.source_balance_moved': false,
      'allowealth.effect.source_already_counted': true,
      'allowealth.effect.destination_balance_moved': true,
    });
  });

  test('reports the balances for a transfer that is saved, repeated, edited and deleted', async () => {
    const body = { fromAccountId: BANK, toAccountId: SAVINGS, amount: PRIVATE.amount };
    const headers = { 'Idempotency-Key': crypto.randomUUID() };
    const saved = await call('POST /api/accounts/transfer', { body, headers });
    const { transactionId: id } = (await saved.json()).data;
    await call('POST /api/accounts/transfer', { body, headers });
    await call('PUT /api/accounts/transfer/[id]', { id, body: { ...body, amount: '12.00' } });
    await call('DELETE /api/transactions/[id]', { id });
    await flush();

    const moved = {
      'allowealth.entity.type': 'transfer',
      'allowealth.effect.source_balance_moved': true,
      'allowealth.effect.destination_balance_moved': true,
    };
    expect(events('operation.completed').map(({ attributes }) => attributes)).toMatchObject([
      { ...moved, 'allowealth.effect.transaction_created': true },
      {
        ...moved,
        'allowealth.effect.transaction_created': false,
        'allowealth.effect.retry_reused': true,
      },
      { ...moved, 'allowealth.effect.transaction_updated': true },
      { ...moved, 'allowealth.effect.transaction_deleted': true },
    ]);
  });

  test('reports a deleted transfer that had moved only one balance', async () => {
    await db.run(
      sql`UPDATE account_history SET recorded_at = ${Math.floor(Date.now() / 1000)} WHERE account_id = ${BANK}`
    );
    const saved = await call('POST /api/transactions', { body: transfer() });
    await call('DELETE /api/transactions/[id]', { id: (await saved.json()).data.id });
    await flush();

    expect(events('operation.completed')[1].attributes).toMatchObject({
      'allowealth.effect.source_balance_moved': false,
      'allowealth.effect.destination_balance_moved': true,
    });
  });

  test('reports a card payment by what happened to the card balance', async () => {
    const day = (date: Date) => date.toISOString().slice(0, 10);
    const body = { fromAccountId: BANK, toAccountId: SAVINGS, amount: '10.00' };
    const balanceOf = async () =>
      (await db.query.accounts.findFirst({ where: (row, { eq }) => eq(row.id, SAVINGS) }))!.balance;
    const cardMoved: boolean[] = [];
    for (const asOf of [day(TOMORROW), day(LAST_MONTH)]) {
      await db.run(
        sql`UPDATE accounts SET type = 'credit_card', account_class = 'debt', balance = '500', initial_balance = '500', card_balance_as_of = ${asOf} WHERE id = ${SAVINGS}`
      );
      let before = await balanceOf();
      const noteMove = async () => {
        const after = await balanceOf();
        cardMoved.push(Number(after) !== Number(before));
        before = after;
      };
      const saved = await call('POST /api/accounts/transfer', { body });
      await noteMove();
      const { transactionId: id } = (await saved.json()).data;
      await call('PUT /api/accounts/transfer/[id]', { id, body: { ...body, amount: '12.00' } });
      await noteMove();
      await call('DELETE /api/transactions/[id]', { id });
      await noteMove();
    }
    await flush();

    expect(cardMoved).toEqual([false, false, false, true, true, true]);
    const completed = events('operation.completed').map(({ attributes }) => attributes);
    expect(completed.map((event) => event['allowealth.effect.destination_balance_moved'])).toEqual(
      cardMoved
    );
    expect(completed.map((event) => event['allowealth.effect.source_balance_moved'])).toEqual(
      cardMoved.map(() => true)
    );
  });

  test('reports a balance update and a bulk change', async () => {
    await call('POST /api/accounts/[id]/balance', { id: BANK, body: { balance: '55.00' } });
    const created = await call('POST /api/transactions', { body: expense() });
    const { id } = (await created.json()).data;
    await call('POST /api/transactions/bulk', {
      body: { action: 'delete', ids: [id, PRIVATE.accountName] },
    });
    await flush();

    const completed = events('operation.completed').map(({ attributes }) => attributes);
    expect(completed[0]).toMatchObject({
      'allowealth.operation': 'account.update_balance',
      'allowealth.effect.balance_updated': true,
    });
    expect(completed[2]).toMatchObject({
      'allowealth.effect.rows_changed': '1',
      'allowealth.effect.rows_failed': '1',
    });
  });

  test('names the invalid fields of a refused save', async () => {
    await call('POST /api/transactions', {
      body: expense({ amount: PRIVATE.accountName, [PRIVATE.accountName]: 1 }),
    });
    await flush();

    expect(only('operation.refused')).toMatchObject({
      'allowealth.operation': 'transaction.create',
      'allowealth.reason_code': 'VALIDATION_ERROR',
      'allowealth.invalid_fields': { values: [{ stringValue: 'amount' }] },
    });
  });

  test('reports refused app passwords with a reason and the token that was used', async () => {
    await call('GET /api/transactions', { bearer: appPassword });
    await call('GET /api/transactions', { bearer: PRIVATE.token });
    await flush();

    expect(events('operation.refused').map(({ attributes }) => attributes)).toMatchObject([
      {
        'allowealth.actor.type': 'app_password',
        'allowealth.actor.token_name': 'Bot [REDACTED]',
        'allowealth.reason_code': 'APP_PASSWORD_PERMISSION_MISSING',
        'http.response.status_code': '403',
      },
      {
        'allowealth.actor.type': 'anonymous',
        'allowealth.reason_code': 'APP_PASSWORD_INVALID',
        'http.response.status_code': '401',
      },
    ]);
  });
});

describe('agent tool events', () => {
  const operationEvents = () =>
    ['operation.completed', 'operation.refused', 'operation.failed'].flatMap(events);
  const onlyOperation = () => {
    expect(operationEvents()).toHaveLength(1);
    const [{ name, attributes }] = operationEvents();
    return { name, ...attributes };
  };

  test('a saved expense gives the event of the API route, plus the tool', async () => {
    const response = await callTool('add_expense', toolExpense());
    const { id } = JSON.parse((await response.json()).result.content[0].text);
    await flush();

    expect(onlyOperation()).toMatchObject({
      name: 'operation.completed',
      'allowealth.operation': 'transaction.create',
      'allowealth.mcp.tool': 'add_expense',
      'allowealth.entity.type': 'transaction',
      'allowealth.entity.ids': { values: [{ stringValue: id }] },
      'allowealth.effect.transaction_created': true,
      'allowealth.actor.type': 'app_password',
      'allowealth.actor.token_name': 'Agent',
      'allowealth.request_id': response.headers.get('X-Request-Id'),
    });
  });

  test('a refused call gives one event with a reason, never the argument', async () => {
    const cases = [
      ['add_expense', toolExpense({ amount: -1 }), 'VALIDATION_ERROR', 'transaction.create'],
      [
        'add_expense',
        toolExpense({ category_name: PRIVATE.search }),
        'CATEGORY_NOT_FOUND',
        'transaction.create',
      ],
      [
        'add_income',
        toolExpense({ category_name: PRIVATE.search }),
        'CATEGORY_NOT_FOUND',
        'transaction.create',
      ],
      ['get_budget_summary', {}, 'APP_PASSWORD_PERMISSION_MISSING', 'mcp.call'],
      ['list_transactions', { limit: 9999 }, 'VALIDATION_ERROR', 'mcp.call'],
      [PRIVATE.accountName, {}, 'TOOL_NOT_AVAILABLE', 'mcp.call'],
      ['constructor', {}, 'TOOL_NOT_AVAILABLE', 'mcp.call'],
    ] as const;
    for (const [tool, args, reason, operation] of cases) {
      sent.length = 0;
      startEventStream();
      const response = await callTool(tool, args);
      await flush();

      expect(response.status).toBe(200);
      expect((await response.json()).result.isError).toBe(true);
      const known = tool.includes('_') ? tool : 'unknown';
      expect(onlyOperation()).toMatchObject({
        name: 'operation.refused',
        'allowealth.operation': operation,
        'allowealth.mcp.tool': known,
        'allowealth.reason_code': reason,
      });
    }
  });

  test('names the invalid argument', async () => {
    await callTool('add_expense', toolExpense({ amount: PRIVATE.accountName }));
    await flush();

    expect(onlyOperation()).toMatchObject({
      'allowealth.invalid_fields': { values: [{ stringValue: 'amount' }] },
    });
  });

  test('a call that breaks gives one failed event with the error type', async () => {
    await refuseInserts();
    await callTool('add_expense', toolExpense());
    await flush();

    expect(onlyOperation()).toMatchObject({
      name: 'operation.failed',
      'allowealth.operation': 'transaction.create',
      'allowealth.mcp.tool': 'add_expense',
      'error.type': expect.stringMatching(/Error$/),
    });
  });

  test('a call without a tool name is one failed event for an unknown tool', async () => {
    for (const params of [{}, null, undefined]) {
      sent.length = 0;
      startEventStream();
      const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params };
      const response = await call('POST /api/mcp', { bearer: mcpPassword, body });
      await flush();

      expect(response.status).toBe(500);
      expect(onlyOperation()).toMatchObject({
        name: 'operation.failed',
        'allowealth.mcp.tool': 'unknown',
      });
    }
  });

  test('a read that works adds only the request event', async () => {
    await callTool('list_accounts');
    await flush();

    expect(operationEvents()).toEqual([]);
    expect(events('http.request')).toHaveLength(1);
  });

  test('a batch is refused before any tool runs', async () => {
    const message = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'add_expense' },
    };
    const response = await call('POST /api/mcp', { bearer: mcpPassword, body: [message, message] });
    await flush();

    expect(response.status).toBe(400);
    expect(operationEvents()).toEqual([]);
  });

  test('calls that share a request keep their own event', async () => {
    const tools = ['add_expense', 'add_income'];
    routes['POST /batch'] = async () => {
      await Promise.all(
        tools.map((tool) =>
          runInToolScope(tool, async () => {
            recordOutcome(() => ({
              entityType: 'transaction',
              entityIds: [`id-${tool}`],
              effects: { transaction_created: true },
            }));
            return {};
          })
        )
      );
      return new Response('done');
    };
    await call('POST /batch');
    delete routes['POST /batch'];
    await flush();

    expect(operationEvents().map(({ attributes }) => attributes)).toMatchObject(
      tools.map((tool) => ({
        'allowealth.mcp.tool': tool,
        'allowealth.entity.ids': { values: [{ stringValue: `id-${tool}` }] },
      }))
    );
  });

  test('every tool that writes has its own operation', () => {
    const writing = registerTools().filter(({ annotations }) => !annotations?.readOnlyHint);
    expect(writing.length).toBeGreaterThan(0);
    for (const { name } of writing) {
      expect(`${name}: ${toolOperationOf(name)}`).not.toBe(`${name}: ${OTHER_TOOL_OPERATION}`);
    }
  });
});

describe('sign-in events', () => {
  test('a Google sign-in that fails says why, without the code or state', async () => {
    const query = `?code=${PRIVATE.token}&state=${PRIVATE.search}`;
    const response = await call('GET /api/auth/callback/google', { query });
    await flush();

    expect(response.status).toBe(302);
    expect(only('operation.refused')).toMatchObject({
      'allowealth.operation': 'sign_in.google',
      'allowealth.reason_code': 'STATE_MISMATCH',
      'http.route': '/api/auth/callback/google',
    });
  });
});

describe('private data', () => {
  test('never leaves the app, whatever the route and however it fails', async () => {
    const query = `?search=${PRIVATE.search}&token=${PRIVATE.token}&email=${PRIVATE.email}`;
    const values = Object.values(PRIVATE);
    const strange = Object.fromEntries(values.map((value) => [value, value]));
    const bodies = [
      expense(),
      transfer(),
      { ...strange, ...expense({ currency: PRIVATE.accountName }) },
      { fromAccountId: BANK, toAccountId: SAVINGS, amount: PRIVATE.amount, notes: PRIVATE.search },
      { fromAccountId: PRIVATE.accountName, toAccountId: SAVINGS, amount: PRIVATE.amount },
      { balance: PRIVATE.balance, notes: PRIVATE.description },
      { action: 'delete', ids: values },
      `{"${PRIVATE.accountName}": ${PRIVATE.amount}`,
    ];
    let requests = 0;
    for (const failing of [false, true]) {
      if (failing) await refuseInserts();
      for (const route of Object.keys(routes)) {
        const inputs = route.startsWith('GET') ? [undefined] : bodies;
        for (const body of inputs) {
          for (const id of [BANK, PRIVATE.accountName, PRIVATE.email]) {
            await call(route, { id, body, query });
            requests++;
          }
        }
        for (const bearer of [appPassword, PRIVATE.token]) {
          await call(route, { id: PRIVATE.accountName, body: inputs[0], query, bearer });
          requests++;
        }
      }
    }
    const toolArguments = [
      toolExpense(),
      { ...strange, ...toolExpense({ currency: PRIVATE.accountName }) },
      toolExpense({ category_name: PRIVATE.search }),
      toolExpense({ account_name: PRIVATE.email, date: PRIVATE.token }),
      { start_date: PRIVATE.search, end_date: PRIVATE.ip, type: PRIVATE.accountName },
    ];
    const toolNames = [...registerTools().map(({ name }) => name), ...values];
    for (const name of toolNames) {
      for (const args of toolArguments) {
        clearRateLimitStore();
        await callTool(name, args);
        requests++;
      }
    }
    await flush();

    expect(events('http.request')).toHaveLength(requests);
    for (const name of [
      'operation.completed',
      'operation.refused',
      'operation.failed',
      'app.log',
    ]) {
      expect(events(name).length).toBeGreaterThan(0);
    }
    const output = sent.join('\n').toLowerCase();
    for (const [kind, value] of Object.entries({ ...PRIVATE, appPassword, mcpPassword })) {
      expect(`${kind}: ${output.includes(value.toLowerCase())}`).toBe(`${kind}: false`);
    }
  });
});

describe('without an endpoint', () => {
  test('nothing is sent and the response still carries a request ID', async () => {
    await stopEventStream();
    sent.length = 0;
    setTestEnv({ OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: '' });
    const originalFetch = globalThis.fetch;
    let networkCalls = 0;
    globalThis.fetch = Object.assign(
      async () => {
        networkCalls++;
        return new Response();
      },
      { preconnect: originalFetch.preconnect }
    );
    try {
      expect(startEventStream()).toBe(false);
      const response = await call('POST /api/transactions', { body: expense() });
      await call('GET /noisy');

      expect(response.status).toBe(201);
      expect(response.headers.get('X-Request-Id')).toMatch(/^[0-9a-f]{32}$/);
      expect(networkCalls).toBe(0);
      expect(sent).toEqual([]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
