import { describe, it, expect, beforeEach } from 'bun:test';
import { AccountService } from '../account.service';
import { createFinanceFixture, type FinanceFixture } from '../test-helpers/finance-fixtures';
import { resetCacheManager } from '@/lib/cache';
import { ServiceErrorCode } from '../service-errors';

describe('AccountService.close()', () => {
  let fixture: FinanceFixture;
  let accountService: AccountService;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    accountService = new AccountService(fixture.memory.db);
  });

  const codeOf = (run: () => Promise<unknown>) =>
    run().then(
      () => null,
      (error: { code?: string; statusCode?: number }) => [error.code, error.statusCode]
    );

  it('should close account with zero balance', async () => {
    const id = fixture.addAccount({ name: 'Old savings', type: 'bank_account', balance: '0' });

    const result = await accountService.close(id, fixture.workspaceId, fixture.userId);

    expect(result?.status).toBe('closed');
    expect(result?.closed_by_user_id).toBe(fixture.userId);
  });

  it('should throw BALANCE_NOT_ZERO when balance is not zero', async () => {
    const id = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '1000' });

    expect(await codeOf(() => accountService.close(id, fixture.workspaceId, null))).toEqual([
      ServiceErrorCode.BALANCE_NOT_ZERO,
      400,
    ]);
  });

  it('should throw ALREADY_CLOSED when account is already closed', async () => {
    const id = fixture.addAccount({
      name: 'Closed savings',
      type: 'bank_account',
      balance: '0',
      status: 'closed',
    });

    expect((await codeOf(() => accountService.close(id, fixture.workspaceId, null)))?.[0]).toBe(
      ServiceErrorCode.ALREADY_CLOSED
    );
  });

  it('should throw ACCOUNT_NOT_FOUND when account does not exist', async () => {
    expect(
      (await codeOf(() => accountService.close('nonexistent', fixture.workspaceId, null)))?.[0]
    ).toBe(ServiceErrorCode.ACCOUNT_NOT_FOUND);
  });
});
