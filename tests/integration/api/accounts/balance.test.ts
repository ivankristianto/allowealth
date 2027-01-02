import { afterEach, describe, expect, it, mock } from 'bun:test';
import { POST } from '@/pages/api/accounts/[id]/balance';
import { resetCacheManager } from '@/lib/cache';
import { accountService } from '@/services';
import { AccountService } from '@/services/account.service';
import { createFinanceFixture } from '@/services/test-helpers/finance-fixtures';

function createApiContext(body: unknown) {
  return {
    request: new Request('http://localhost/api/accounts/account-1/balance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params: { id: 'account-1' },
    locals: { user: { id: 'user-1', workspaceId: 'workspace-1', role: 'admin' } },
  } as any;
}

describe('POST /api/accounts/:id/balance', () => {
  const originalUpdateBalance = accountService.updateBalance;

  afterEach(() => {
    accountService.updateBalance = originalUpdateBalance;
  });

  function stubUpdateBalance() {
    const updateBalance = mock(async () => ({ id: 'account-1', balance: '100' }));
    accountService.updateBalance = updateBalance as any;
    return updateBalance;
  }

  it('accepts the millisecond UTC timestamp that Date.toISOString() produces', async () => {
    const updateBalance = stubUpdateBalance();

    const response = await POST(
      createApiContext({ balance: '100', recorded_at: '2099-01-31T12:00:00.000Z' })
    );

    expect(response.status).toBe(200);
    const [, , input] = updateBalance.mock.calls[0] as unknown as [
      string,
      string,
      { recorded_at: Date },
    ];
    expect(input.recorded_at.toISOString()).toBe('2099-01-31T12:00:00.000Z');
  });

  it('keeps second precision so distinct snapshots on one day stay distinct', async () => {
    const updateBalance = stubUpdateBalance();

    const response = await POST(
      createApiContext({ balance: '100', recorded_at: '2099-01-31T23:00:01Z' })
    );

    expect(response.status).toBe(200);
    const [, , input] = updateBalance.mock.calls[0] as unknown as [
      string,
      string,
      { recorded_at: Date },
    ];
    expect(input.recorded_at.toISOString()).toBe('2099-01-31T23:00:01.000Z');
  });

  it('rejects a timestamp without a timezone, which would parse in server-local time', async () => {
    const updateBalance = stubUpdateBalance();

    const response = await POST(
      createApiContext({ balance: '100', recorded_at: '2099-01-31T23:00' })
    );

    expect(response.status).toBe(400);
    expect(updateBalance).not.toHaveBeenCalled();
  });

  it('records at the current time when recorded_at is omitted', async () => {
    const updateBalance = stubUpdateBalance();

    const response = await POST(createApiContext({ balance: '100' }));

    expect(response.status).toBe(200);
    const [, , input] = updateBalance.mock.calls[0] as unknown as [
      string,
      string,
      { recorded_at?: Date },
    ];
    expect(input.recorded_at).toBeUndefined();
  });

  describe('an account that cannot take a balance', () => {
    async function postTo(accountId: string, workspaceId: string, service: AccountService) {
      accountService.updateBalance = service.updateBalance.bind(service);
      const context = createApiContext({ balance: '250' });
      context.params.id = accountId;
      context.locals.user.workspaceId = workspaceId;
      const response = await POST(context);
      return { status: response.status, body: await response.json() };
    }

    it('answers 404 alike for an unknown account and one in another workspace', async () => {
      resetCacheManager();
      const mine = createFinanceFixture('ws-mine');
      const other = createFinanceFixture('ws-other', mine.memory);
      const theirs = other.addAccount({ name: 'Bank', type: 'bank_account', balance: '100' });
      const service = new AccountService(mine.memory.db as never);

      const unknown = await postTo('missing', mine.workspaceId, service);
      expect(unknown).toMatchObject({
        status: 404,
        body: { error: { code: 'ACCOUNT_NOT_FOUND', message: 'Account not found' } },
      });
      expect(await postTo(theirs, mine.workspaceId, service)).toEqual(unknown);
      expect((await service.findById(theirs, other.workspaceId))?.balance).toBe('100');
    });

    it('answers 400 for a closed account and says to reopen it', async () => {
      resetCacheManager();
      const fixture = createFinanceFixture();
      const closed = fixture.addAccount({
        name: 'Old bank',
        type: 'bank_account',
        balance: '0',
        status: 'closed',
      });
      const service = new AccountService(fixture.memory.db as never);

      expect(await postTo(closed, fixture.workspaceId, service)).toMatchObject({
        status: 400,
        body: {
          error: {
            code: 'ACCOUNT_CLOSED',
            message: 'This account is closed. Reopen it to update its balance.',
          },
        },
      });
    });
  });
});
