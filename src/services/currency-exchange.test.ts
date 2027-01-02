import { beforeEach, describe, expect, it } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { TransferService } from './transfer.service';
import { EXCHANGE_IMPORT_MESSAGE, TransactionService } from './transaction.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

describe('exchange between currencies', () => {
  let fixture: FinanceFixture;
  let accounts: AccountService;
  let exchanges: TransferService;
  let transactions: TransactionService;
  let today: string;
  let usd: string;
  let idr: string;

  const balanceOf = (id: string) =>
    (
      fixture.memory.raw.query('SELECT balance FROM accounts WHERE id = ?').get(id) as {
        balance: string;
      }
    ).balance;

  const exchange = (from: string, to: string, amount: string, toAmount: string) =>
    accounts.transfer(from, to, amount, fixture.workspaceId, {
      createdByUserId: fixture.userId,
      toAmount,
    });

  beforeEach(async () => {
    resetCacheManager();
    fixture = createFinanceFixture();
    accounts = new AccountService(fixture.memory.db);
    exchanges = new TransferService(fixture.memory.db);
    transactions = new TransactionService(fixture.memory.db);
    today = await new WorkspaceMetaService(fixture.memory.db).getWorkspaceToday(
      fixture.workspaceId
    );
    usd = fixture.addAccount({
      name: 'Dollar savings',
      type: 'bank_account',
      balance: '2500',
      currency: 'USD',
    });
    idr = fixture.addAccount({ name: 'Rupiah bank', type: 'bank_account', balance: '1000000' });
  });

  it('works from IDR to USD as well', async () => {
    await exchange(idr, usd, '815000', '50');

    expect(balanceOf(idr)).toBe('185000');
    expect(balanceOf(usd)).toBe('2550');
  });

  it('pays a USD credit card from IDR by the amount the card receives', async () => {
    const card = fixture.addAccount({
      name: 'Dollar card',
      type: 'credit_card',
      balance: '300',
      currency: 'USD',
    });

    await exchange(idr, card, '815000', '50');

    expect(balanceOf(card)).toBe('250.00');
    expect(balanceOf(idr)).toBe('185000');
  });

  it('charges a USD card by the amount sent when it funds an IDR account', async () => {
    const card = fixture.addAccount({
      name: 'Dollar card',
      type: 'credit_card',
      balance: '0',
      currency: 'USD',
    });

    await exchange(card, idr, '20', '326000');

    expect(balanceOf(card)).toBe('20.00');
    expect(balanceOf(idr)).toBe('1326000');
  });

  it('stays out of income and expense totals', async () => {
    await exchange(usd, idr, '1000', '16300000');
    const month = {
      workspace_id: fixture.workspaceId,
      start_date: new Date(`${today.slice(0, 8)}01T00:00:00.000Z`),
      end_date: new Date(`${today}T23:59:59.999Z`),
    };

    for (const currency of ['USD', 'IDR'] as const) {
      expect(await transactions.getMonthSummary({ ...month, currency })).toEqual({
        income: 0,
        expenses: 0,
        transactionCount: 0,
      });
    }
  });

  it('counts the amount received on the destination ledger and the amount sent on the source', async () => {
    await exchange(usd, idr, '1000', '16300000');
    const [year, month] = today.split('-').map(Number);

    const idrMonth = await transactions.getTransactionsByAccount(
      idr,
      fixture.workspaceId,
      year!,
      month!
    );
    const usdMonth = await transactions.getTransactionsByAccount(
      usd,
      fixture.workspaceId,
      year!,
      month!
    );
    expect(idrMonth.summary.totalTransfersIn).toBe('16300000');
    expect(usdMonth.summary.totalTransfersOut).toBe('1000');

    const ledger = (account: string) =>
      transactions.getLedgerDailyTotals({
        workspace_id: fixture.workspaceId,
        ledger_account_id: account,
      });
    expect((await ledger(idr)).map((day) => day.total)).toEqual([16300000]);
    expect((await ledger(usd)).map((day) => day.total)).toEqual([-1000]);
  });

  it('nets the received amount into the destination account check', async () => {
    await exchange(usd, idr, '1000', '16300000');
    const until = new Date(`${today}T23:59:59.999Z`);

    const flows = await transactions.getAccountNetFlows(
      fixture.workspaceId,
      new Map([
        [usd, until],
        [idr, until],
      ]),
      new Date(`${today}T00:00:00.000Z`),
      until
    );

    expect(flows.get(idr)).toBe(16300000);
    expect(flows.get(usd)).toBe(-1000);
  });

  describe('edit', () => {
    it('reverses the old amounts and applies the new ones', async () => {
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      await exchanges.update(transactionId, fixture.workspaceId, fixture.userId, {
        fromAccountId: usd,
        toAccountId: idr,
        amount: '900',
        toAmount: '14800000',
        description: 'Ran short',
      });

      expect(balanceOf(usd)).toBe('1600');
      expect(balanceOf(idr)).toBe('15800000');
      const row = fixture.memory.raw
        .query('SELECT amount, to_amount, description FROM transactions WHERE id = ?')
        .get(transactionId);
      expect(row).toEqual({ amount: '900', to_amount: '14800000', description: 'Ran short' });
    });

    it('moves the received amount to a new destination account', async () => {
      const wallet = fixture.addAccount({ name: 'Wallet', type: 'e_wallet', balance: '0' });
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      await exchanges.update(transactionId, fixture.workspaceId, fixture.userId, {
        fromAccountId: usd,
        toAccountId: wallet,
        amount: '1000',
        toAmount: '16300000',
      });

      expect(balanceOf(idr)).toBe('1000000');
      expect(balanceOf(wallet)).toBe('16300000');
      expect(balanceOf(usd)).toBe('1500');
    });

    it('refuses accounts that share a currency', async () => {
      const wallet = fixture.addAccount({ name: 'Wallet', type: 'e_wallet', balance: '0' });
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      const error = await exchanges
        .update(transactionId, fixture.workspaceId, fixture.userId, {
          fromAccountId: wallet,
          toAccountId: idr,
          amount: '1000',
          toAmount: '1000',
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ServiceError);
      expect((error as ServiceError).statusCode).toBe(400);
      expect(balanceOf(idr)).toBe('17300000');
    });

    it('rejects an amount change through the plain transaction update', async () => {
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      const error = await transactions
        .update(transactionId, fixture.workspaceId, { amount: '5' }, fixture.userId)
        .catch((e: unknown) => e);

      expect((error as ServiceError).statusCode).toBe(400);
      await transactions.update(
        transactionId,
        fixture.workspaceId,
        { description: 'Renamed' },
        fixture.userId
      );
      expect(balanceOf(usd)).toBe('1500');
    });
  });

  describe('delete', () => {
    it('gives both accounts back what the exchange moved', async () => {
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      await transactions.delete(transactionId, fixture.workspaceId, fixture.userId);

      expect(balanceOf(usd)).toBe('2500');
      expect(balanceOf(idr)).toBe('1000000');
    });

    it('reverses once when the same exchange is deleted twice at the same time', async () => {
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      await Promise.all([
        transactions.delete(transactionId, fixture.workspaceId, fixture.userId),
        transactions.bulkDelete([transactionId], fixture.workspaceId, fixture.userId),
      ]);

      expect(balanceOf(usd)).toBe('2500');
      expect(balanceOf(idr)).toBe('1000000');
    });

    it('does the same in a bulk delete', async () => {
      const { transactionId } = await exchange(usd, idr, '1000', '16300000');

      await transactions.bulkDelete([transactionId], fixture.workspaceId, fixture.userId);

      expect(balanceOf(usd)).toBe('2500');
      expect(balanceOf(idr)).toBe('1000000');
    });

    it('puts a paid USD card back to what it owed', async () => {
      const card = fixture.addAccount({
        name: 'Dollar card',
        type: 'credit_card',
        balance: '300',
        currency: 'USD',
      });
      const { transactionId } = await exchange(idr, card, '815000', '50');

      await transactions.delete(transactionId, fixture.workspaceId, fixture.userId);

      expect(balanceOf(card)).toBe('300.00');
      expect(balanceOf(idr)).toBe('1000000');
    });
  });

  describe('CSV', () => {
    it('exports both amounts', async () => {
      await exchange(usd, idr, '1000', '16300000');

      const { csv } = await transactions.exportToCSV({ workspace_id: fixture.workspaceId });
      const [header, row] = csv.split('\n');

      expect(header).toBe(
        'date,type,amount,currency,category,account,description,to_account,to_amount,to_currency'
      );
      expect(row).toBe(`${today},transfer,1000,USD,,Dollar savings,,Rupiah bank,16300000,IDR`);
    });

    it('rejects an imported transfer between currencies, even with the amount received', async () => {
      const result = await transactions.importFromCSV(
        fixture.workspaceId,
        fixture.userId,
        [
          {
            date: today,
            type: 'transfer',
            amount: '100',
            currency: 'USD',
            category: '',
            account: 'Dollar savings',
            description: '',
            to_account: 'Rupiah bank',
            to_amount: '1630000',
          },
        ],
        { to_account: 'to_account', to_amount: 'to_amount' }
      );

      expect(result.imported).toBe(0);
      expect(result.errors).toEqual([{ row: 1, message: EXCHANGE_IMPORT_MESSAGE }]);
      expect(balanceOf(usd)).toBe('2500');
    });
  });
});
