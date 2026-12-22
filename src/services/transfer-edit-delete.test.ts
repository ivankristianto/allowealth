import { beforeEach, describe, expect, it, setSystemTime, afterEach } from 'bun:test';
import { eq } from 'drizzle-orm';
import * as schema from '@/db/schema/sqlite';
import { runTransaction } from '@/db';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { syncCardBalances } from './card-balance.service';
import { CreditCardBillService } from './credit-card-bill.service';
import { ScheduleService } from './schedule.service';
import { ServiceError, ServiceErrorCode } from './service-errors';
import { TimeDepositService } from './time-deposit.service';
import { TRANSFER_TERMS_MESSAGE, TransactionService } from './transaction.service';
import { TransferService, type UpdateTransferInput } from './transfer.service';
import { createFinanceFixture } from './test-helpers/finance-fixtures';

const PAST = new Date('2026-05-20T05:00:00Z');
const NOW = new Date('2026-07-10T05:00:00Z');

interface Entry {
  from: string;
  to: string;
  amount: string;
  toAmount?: string;
  date?: string;
  bill?: string;
}

function createWorld() {
  const fixture = createFinanceFixture('ws-finance');
  const { db, raw } = fixture.memory;
  const accounts = new AccountService(db);
  const transfers = new TransferService(db);
  const transactions = new TransactionService(db);
  const ids: Record<string, string> = {
    bank: fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' }),
    wallet: fixture.addAccount({ name: 'Wallet', type: 'e_wallet', balance: '500' }),
    savings: fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '200' }),
    dollars: fixture.addAccount({
      name: 'Dollars',
      type: 'bank_account',
      balance: '90',
      currency: 'USD',
    }),
    card: fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '0' }),
    loan: fixture.addAccount({ name: 'Loan', type: 'loan', balance: '700' }),
  };
  raw.run(
    `UPDATE accounts SET statement_day = 15, due_day = 28, card_bills_from = '2026-01-01', card_balance_as_of = '2026-03-31' WHERE id = ?`,
    [ids.card!]
  );
  for (const [date, amount] of [
    ['2026-04-10', '100'],
    ['2026-05-10', '80'],
    ['2026-06-10', '60'],
  ] as const) {
    fixture.addTransaction({ type: 'expense', amount, date, accountId: ids.card! });
  }
  runTransaction(db, (tx) => syncCardBalances(tx, fixture.workspaceId));
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const enter = async (entry: Entry) =>
    (
      await accounts.transfer(ids[entry.from]!, ids[entry.to]!, entry.amount, fixture.workspaceId, {
        createdByUserId: fixture.userId,
        toAmount: entry.toAmount,
        transactionDate: day(entry.date ?? '2026-05-20'),
        cardStatementDate: entry.bill,
      })
    ).transactionId;
  const edit = (id: string, entry: Entry, extra: Partial<UpdateTransferInput> = {}) =>
    transfers.update(id, fixture.workspaceId, fixture.userId, {
      fromAccountId: ids[entry.from]!,
      toAccountId: ids[entry.to]!,
      amount: entry.amount,
      toAmount: entry.toAmount,
      transactionDate: day(entry.date ?? '2026-05-20'),
      ...extra,
    });
  const remove = (id: string) => transactions.delete(id, fixture.workspaceId, fixture.userId);
  const balances = () =>
    Object.fromEntries(
      Object.entries(ids).map(([name, id]) => [
        name,
        Number(
          (raw.query('SELECT balance FROM accounts WHERE id = ?').get(id) as { balance: string })
            .balance
        ),
      ])
    );
  const monthEnd = async (month: number) => {
    resetCacheManager();
    const rows = await accounts.getSnapshotForMonth(fixture.workspaceId, 2026, month);
    return Object.fromEntries(
      Object.entries(ids).map(([name, id]) => [
        name,
        Number(rows.find((row) => row.id === id)?.snapshot_balance),
      ])
    );
  };
  const bills = async () => {
    const { cards } = await new CreditCardBillService(db).listStatements(fixture.workspaceId);
    return cards.map((card) => card.bills);
  };
  const state = async () => ({
    balances: balances(),
    may: await monthEnd(5),
    june: await monthEnd(6),
    bills: await bills(),
  });
  return { fixture, accounts, transfers, transactions, ids, enter, edit, remove, balances, state };
}

type World = ReturnType<typeof createWorld>;

async function failure(run: Promise<unknown>): Promise<ServiceError> {
  const error = await run.then(
    () => null,
    (caught: unknown) => caught
  );
  expect(error).toBeInstanceOf(ServiceError);
  return error as ServiceError;
}

describe('editing and deleting a transfer', () => {
  let world: World;

  beforeEach(() => {
    resetCacheManager();
    setSystemTime(PAST);
    world = createWorld();
  });
  afterEach(() => {
    setSystemTime();
  });

  const freshState = async (entry: Entry | null) => {
    setSystemTime(PAST);
    const fresh = createWorld();
    if (entry) await fresh.enter(entry);
    setSystemTime(NOW);
    return fresh.state();
  };

  const bankToWallet: Entry = { from: 'bank', to: 'wallet', amount: '300' };
  const cases: Array<[string, Entry, Entry]> = [
    ['a smaller amount', bankToWallet, { ...bankToWallet, amount: '120.50' }],
    ['swapped accounts', bankToWallet, { from: 'wallet', to: 'bank', amount: '300' }],
    ['another From account', bankToWallet, { ...bankToWallet, from: 'savings', amount: '50' }],
    ['another To account', bankToWallet, { ...bankToWallet, to: 'savings' }],
    ['both accounts changed', bankToWallet, { from: 'savings', to: 'loan', amount: '40' }],
    ['an earlier date', bankToWallet, { ...bankToWallet, date: '2026-04-02' }],
    ['a card on the To side', bankToWallet, { ...bankToWallet, to: 'card' }],
    [
      'a card payment of another amount',
      { ...bankToWallet, to: 'card' },
      { ...bankToWallet, to: 'card', amount: '45' },
    ],
    [
      'a card payment sent elsewhere',
      { ...bankToWallet, to: 'card' },
      { ...bankToWallet, to: 'savings' },
    ],
    [
      'a card payment dated before the opening balance',
      { ...bankToWallet, to: 'card' },
      { ...bankToWallet, to: 'card', date: '2026-03-02' },
    ],
    ['a cash advance from the card', bankToWallet, { ...bankToWallet, from: 'card' }],
    [
      'accounts whose currencies now differ',
      bankToWallet,
      { from: 'bank', to: 'dollars', amount: '160', toAmount: '10' },
    ],
    [
      'accounts whose currencies match again',
      { from: 'dollars', to: 'bank', amount: '10', toAmount: '160' },
      bankToWallet,
    ],
  ];

  for (const [name, entered, corrected] of cases) {
    it(`edits to ${name} as if it was entered that way`, async () => {
      const id = await world.enter(entered);
      setSystemTime(NOW);

      await world.edit(id, corrected);

      expect(await world.state()).toEqual(await freshState(corrected));
    });

    it(`deletes after an edit to ${name} as if it was never entered`, async () => {
      const id = await world.enter(entered);
      setSystemTime(NOW);

      await world.edit(id, corrected);
      await world.remove(id);

      expect(await world.state()).toEqual(await freshState(null));
    });
  }

  it('carries the correction through later transfers of the same accounts', async () => {
    const id = await world.enter(bankToWallet);
    setSystemTime(new Date('2026-05-25T05:00:00Z'));
    await world.enter({ from: 'wallet', to: 'savings', amount: '20', date: '2026-05-25' });
    setSystemTime(NOW);

    await world.edit(id, { ...bankToWallet, amount: '100' });

    const { balances, may, june } = await world.state();
    expect(balances).toMatchObject({ bank: 900, wallet: 580, savings: 220 });
    expect(may).toEqual({ ...balances, card: 180 });
    expect(june).toEqual(balances);
  });

  it('keeps a balance set by hand in the history and moves the current one by the difference', async () => {
    const id = await world.enter(bankToWallet);
    setSystemTime(new Date('2026-06-05T05:00:00Z'));
    await world.accounts.updateBalance(world.ids.bank!, world.fixture.workspaceId, {
      balance: '650',
    });
    setSystemTime(NOW);

    await world.edit(id, { ...bankToWallet, amount: '100' });

    const edited = await world.state();
    expect(edited.balances.bank).toBe(850);
    expect(edited.may.bank).toBe(900);
    expect(edited.june.bank).toBe(650);
    await world.remove(id);
    expect(world.balances().bank).toBe(950);
  });

  it('does not move a card whose balance was set by hand after the payment', async () => {
    const id = await world.enter({ ...bankToWallet, to: 'card' });
    setSystemTime(new Date('2026-06-05T05:00:00Z'));
    await world.accounts.updateBalance(world.ids.card!, world.fixture.workspaceId, {
      balance: '400',
    });
    setSystemTime(NOW);
    const before = world.balances().card;

    await world.remove(id);

    expect(world.balances()).toMatchObject({ card: before, bank: 1000 });
  });

  describe('an account that changed type after the transfer', () => {
    const changeType = (name: string, type: 'loan' | 'e_wallet') =>
      world.accounts.update(world.ids[name]!, world.fixture.workspaceId, { type });

    for (const [name, entered, account, type, start] of [
      ['an asset that became a loan', bankToWallet, 'wallet', 'loan', 500],
      ['a card that became a wallet', { ...bankToWallet, to: 'card' }, 'card', 'e_wallet', 240],
      [
        'the received side of an exchange',
        { from: 'dollars', to: 'wallet', amount: '10', toAmount: '160' },
        'wallet',
        'loan',
        500,
      ],
    ] as const) {
      it(`keeps the balance of ${name} on a note edit and returns it on delete`, async () => {
        const id = await world.enter(entered);
        await changeType(account, type);
        const before = world.balances();

        await world.edit(id, entered, { description: 'Renamed' });
        expect(world.balances()).toEqual(before);

        await world.remove(id);
        expect(world.balances()[account]).toBe(start);
      });
    }
  });

  it('swaps the sides of an account that became a loan and returns what it moved', async () => {
    const id = await world.enter(bankToWallet);
    await world.accounts.update(world.ids.wallet!, world.fixture.workspaceId, { type: 'loan' });

    await world.edit(id, { from: 'wallet', to: 'bank', amount: '300' });
    expect(world.balances()).toMatchObject({ bank: 1300, wallet: 200 });
    await world.edit(id, { from: 'wallet', to: 'bank', amount: '100' });
    expect(world.balances()).toMatchObject({ bank: 1100, wallet: 400 });

    await world.remove(id);
    expect(world.balances()).toMatchObject({ bank: 1000, wallet: 500 });
  });

  it('reports one refused transfer in a bulk delete and deletes the rest', async () => {
    const { fixture, accounts, ids } = world;
    const refused = await world.enter({ from: 'savings', to: 'bank', amount: '200' });
    const other = await world.enter({ from: 'bank', to: 'wallet', amount: '50' });
    await accounts.close(ids.savings!, fixture.workspaceId, null);
    fixture.memory.raw.run('UPDATE transactions SET account_id = ? WHERE id = ?', [
      ids.wallet!,
      refused,
    ]);

    const result = await world.transactions.bulkDelete(
      [refused, other],
      fixture.workspaceId,
      fixture.userId
    );

    expect(result).toMatchObject({ updated: 1, failed: 1, errors: [{ id: refused }] });
    expect(world.balances()).toMatchObject({ bank: 1200, wallet: 500 });
  });

  describe('card bills', () => {
    const payment: Entry = {
      from: 'bank',
      to: 'card',
      amount: '80',
      date: '2026-05-20',
      bill: '2026-05-15',
    };
    const billState = async (statementDate: string) =>
      (await world.state()).bills[0]?.find((bill) => bill.statementDate === statementDate);

    it('follows a changed payment and a deleted one', async () => {
      const id = await world.enter(payment);
      setSystemTime(NOW);
      expect(await billState('2026-05-15')).toMatchObject({ status: 'paid' });

      await world.edit(id, { ...payment, amount: '30' });
      expect(await billState('2026-05-15')).toMatchObject({
        status: 'partial',
        remaining: '50.00',
      });

      await world.remove(id);
      expect(await billState('2026-05-15')).toMatchObject({ status: 'unpaid' });
    });

    it('stops naming the bill once the payment is dated before it closed', async () => {
      const id = await world.enter(payment);
      setSystemTime(NOW);

      await world.edit(id, { ...payment, date: '2026-05-01' });

      expect(await billState('2026-05-15')).toMatchObject({ status: 'unpaid' });
      expect(await billState('2026-04-15')).toMatchObject({ status: 'partial', paid: '80.00' });
    });
  });

  describe('a transfer that never moved balances', () => {
    const importTransfer = async (toAccount = 'Wallet') => {
      const result = await world.transactions.importFromCSV(
        world.fixture.workspaceId,
        world.fixture.userId,
        [
          {
            date: '2026-05-20',
            type: 'transfer',
            amount: '300',
            currency: 'IDR',
            category: '',
            account: 'Bank',
            description: 'Imported',
            to_account: toAccount,
          },
        ],
        { to_account: 'to_account' }
      );
      expect(result.imported).toBe(1);
      return (
        world.fixture.memory.raw
          .query("SELECT id FROM transactions WHERE description = 'Imported'")
          .get() as { id: string }
      ).id;
    };

    it('changes and deletes an imported row without touching bank balances', async () => {
      const before = world.balances();
      const id = await importTransfer();

      await world.edit(id, { from: 'bank', to: 'savings', amount: '40' });
      expect(world.balances()).toEqual(before);

      await world.remove(id);
      expect(world.balances()).toEqual(before);
    });

    it('still moves a card, whose balance is worked out from its rows', async () => {
      const start = world.balances();
      const id = await importTransfer('Card');
      expect(world.balances().card).toBe(start.card! - 300);

      await world.edit(id, { from: 'bank', to: 'card', amount: '40' });
      expect(world.balances()).toEqual({ ...start, card: start.card! - 40 });

      await world.remove(id);
      expect(world.balances()).toEqual(start);
    });

    it('refuses to turn an imported row into an exchange', async () => {
      const id = await importTransfer();

      const error = await failure(
        world.edit(id, { from: 'bank', to: 'dollars', amount: '160', toAmount: '10' })
      );

      expect(error.message).toContain('was imported');
      expect(world.balances().dollars).toBe(90);
    });

    it('treats a transfer created through the transactions API the same way', async () => {
      const before = world.balances();
      const row = await world.transactions.create({
        workspace_id: world.fixture.workspaceId,
        created_by_user_id: world.fixture.userId,
        type: 'transfer',
        amount: '10',
        currency: 'IDR',
        account_id: world.ids.bank!,
        to_account_id: world.ids.wallet!,
        transaction_date: new Date('2026-05-20T00:00:00Z'),
      });

      await world.remove(row!.id);

      expect(world.balances()).toEqual(before);
    });
  });

  describe('a deactivated account', () => {
    it('refuses the change, says where to go, and leaves both balances alone', async () => {
      const id = await world.enter({ from: 'savings', to: 'bank', amount: '200' });
      await world.accounts.close(world.ids.savings!, world.fixture.workspaceId, null);
      const before = world.balances();

      for (const attempt of [
        () => world.edit(id, { from: 'wallet', to: 'bank', amount: '200' }),
        () => world.remove(id),
      ]) {
        const error = await failure(attempt());
        expect(error.code).toBe(ServiceErrorCode.ACCOUNT_CLOSED);
        expect(error.message).toContain('"Savings" is deactivated. Reopen it');
      }
      const bulk = await world.transactions.bulkDelete(
        [id],
        world.fixture.workspaceId,
        world.fixture.userId
      );
      expect(bulk).toMatchObject({ updated: 0, failed: 1 });
      expect(world.balances()).toEqual(before);
    });

    it('sends the transfer that closed a deposit back through reopening the deposit', async () => {
      const { fixture, accounts, ids } = world;
      const deposits = new TimeDepositService(
        fixture.memory.db,
        accounts,
        new ScheduleService(fixture.memory.db)
      );
      const deposit = await deposits.create(
        {
          workspace_id: fixture.workspaceId,
          created_by_user_id: fixture.userId,
          name: 'Deposit',
          type: 'time_deposit',
          category_id: null,
          balance: '5000',
          currency: 'IDR',
        },
        {
          coupon_rate_pct: '6',
          purchase_date: '2026-02-01',
          maturity_date: '2026-05-01',
          frequency: 'at_maturity',
          payout_account_id: ids.bank!,
        }
      );
      const closed = await deposits.close(fixture.workspaceId, fixture.userId, deposit!.id, {
        landing_account_id: ids.bank!,
      });
      const id = closed.transfer_transaction_id!;

      expect((await failure(world.remove(id))).message).toContain('"Deposit" is deactivated');
      expect(world.balances().bank).toBe(6000);

      await accounts.reopen(deposit!.id, fixture.workspaceId);
      await world.remove(id);

      expect(world.balances().bank).toBe(1000);
      const reopened = await accounts.findById(deposit!.id, fixture.workspaceId);
      expect(reopened).toMatchObject({ balance: '5000', status: 'active' });
    });
  });

  describe('repeats and failures', () => {
    it('applies the same edit once when it is submitted twice', async () => {
      const id = await world.enter(bankToWallet);
      const corrected = { ...bankToWallet, amount: '120' };

      await Promise.all([world.edit(id, corrected), world.edit(id, corrected)]);

      expect(world.balances()).toMatchObject({ bank: 880, wallet: 620 });
    });

    it('reverses once when it is deleted twice, and records one deletion in a bulk repeat', async () => {
      const id = await world.enter(bankToWallet);
      const bulk = () =>
        world.transactions.bulkDelete([id], world.fixture.workspaceId, world.fixture.userId);

      await Promise.all([world.remove(id), bulk(), bulk()]);

      expect(world.balances()).toMatchObject({ bank: 1000, wallet: 500 });
    });

    it('ends consistent when an edit and a delete arrive together', async () => {
      const id = await world.enter(bankToWallet);

      await Promise.allSettled([
        world.edit(id, { ...bankToWallet, amount: '120' }),
        world.remove(id),
      ]);

      expect(world.balances()).toMatchObject({ bank: 1000, wallet: 500 });
    });

    it('rolls everything back when a balance write fails', async () => {
      const id = await world.enter(bankToWallet);
      const before = world.balances();
      world.fixture.memory.raw.run(
        `CREATE TRIGGER stop_wallet BEFORE UPDATE OF balance ON accounts WHEN NEW.name = 'Wallet'
         BEGIN SELECT RAISE(ABORT, 'stopped'); END`
      );

      await expect(world.edit(id, { ...bankToWallet, amount: '120' })).rejects.toThrow();
      await expect(world.remove(id)).rejects.toThrow();

      expect(world.balances()).toEqual(before);
      const row = world.fixture.memory.db
        .select()
        .from(schema.transactions)
        .where(eq(schema.transactions.id, id))
        .get();
      expect(row).toMatchObject({ amount: '300', deleted_at: null });
    });
  });

  describe('validation', () => {
    it('refuses what creating a transfer refuses', async () => {
      const id = await world.enter(bankToWallet);
      const refusals: Array<[Entry, string]> = [
        [{ ...bankToWallet, to: 'bank' }, 'itself'],
        [{ ...bankToWallet, amount: '0' }, 'Transfer amount'],
        [{ ...bankToWallet, date: '2026-05-21' }, 'future'],
        [{ ...bankToWallet, to: 'dollars' }, 'Enter the amount received in USD'],
        [{ ...bankToWallet, toAmount: '5' }, 'different currencies'],
      ];

      for (const [entry, message] of refusals) {
        expect((await failure(world.edit(id, entry))).message).toContain(message);
      }
      expect(world.balances()).toMatchObject({ bank: 700, wallet: 800 });
    });

    it('keeps its amounts and accounts out of the plain transaction update', async () => {
      const id = await world.enter(bankToWallet);
      const { transactions, fixture, ids } = world;

      const error = await failure(
        transactions.update(id, fixture.workspaceId, { amount: '5' }, fixture.userId)
      );
      const bulk = await transactions.bulkUpdateAccount(
        [id],
        ids.savings!,
        fixture.workspaceId,
        fixture.userId
      );

      expect(error.message).toBe(TRANSFER_TERMS_MESSAGE);
      expect(bulk.errors).toEqual([{ id, error: TRANSFER_TERMS_MESSAGE }]);
      expect(world.balances()).toMatchObject({ bank: 700, wallet: 800 });
    });

    it('refuses to edit an expense', async () => {
      const id = world.fixture.addTransaction({
        type: 'expense',
        amount: '5',
        date: '2026-05-01',
        accountId: world.ids.bank!,
      });

      expect((await failure(world.edit(id, bankToWallet))).message).toContain('Only a transfer');
    });
  });
});
