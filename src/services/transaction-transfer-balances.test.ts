import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { createFinanceFixture } from './test-helpers/finance-fixtures';
import { TransactionService } from './transaction.service';
import { TransferService } from './transfer.service';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function createWorld() {
  const fixture = createFinanceFixture('ws-api-transfer');
  const { db, raw } = fixture.memory;
  const { workspaceId, userId } = fixture;
  const accounts = new AccountService(db);
  const transactions = new TransactionService(db);
  const ids = {
    bank: fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' }),
    policy: fixture.addAccount({ name: 'Policy', type: 'insurance_cash_value', balance: '200' }),
    savings: fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '50' }),
    loan: fixture.addAccount({ name: 'Loan', type: 'loan', balance: '700' }),
    card: fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '300' }),
  };
  type Name = keyof typeof ids;
  raw.run("UPDATE accounts SET card_balance_as_of = '2026-07-05' WHERE id = ?", [ids.card]);

  const balance = (name: Name) =>
    Number(
      (
        raw.query('SELECT balance FROM accounts WHERE id = ?').get(ids[name]) as {
          balance: string;
        }
      ).balance
    );
  return {
    accounts,
    workspaceId,
    ids,
    raw,
    balance,
    balances: () => ({
      bank: balance('bank'),
      policy: balance('policy'),
      savings: balance('savings'),
      loan: balance('loan'),
      card: balance('card'),
    }),
    create: async (from: Name, to: Name, amount: string, date = '2026-07-08') => {
      const saved = await transactions.create({
        workspace_id: workspaceId,
        created_by_user_id: userId,
        type: 'transfer',
        amount,
        currency: 'IDR',
        account_id: ids[from],
        to_account_id: ids[to],
        transaction_date: day(date),
      });
      if (!saved || !('balance_updates' in saved)) throw new Error('no balance updates');
      return saved;
    },
    edit: (id: string, from: Name, to: Name, amount: string, date = '2026-07-08') =>
      new TransferService(db).update(id, workspaceId, userId, {
        fromAccountId: ids[from],
        toAccountId: ids[to],
        amount,
        transactionDate: day(date),
      }),
    remove: (id: string) => transactions.delete(id, workspaceId, userId),
    bulkRemove: (id: string) => transactions.bulkDelete([id], workspaceId, userId),
    record: (name: Name, amount: string, at?: string) =>
      accounts.updateBalance(ids[name], workspaceId, {
        balance: amount,
        recorded_at: at ? new Date(at) : undefined,
      }),
    links: (transferId: string) =>
      raw
        .query<
          {
            account_id: string;
            balance: string;
            balance_change: string | null;
            transfer_side: string;
          },
          [string]
        >(
          'SELECT account_id, balance, balance_change, transfer_side FROM account_history WHERE transaction_id = ? ORDER BY transfer_side'
        )
        .all(transferId),
  };
}

describe('a transfer created as a transaction', () => {
  let world: ReturnType<typeof createWorld>;

  beforeEach(() => {
    resetCacheManager();
    setSystemTime(new Date('2026-07-10T05:00:00Z'));
    world = createWorld();
  });
  afterEach(() => {
    setSystemTime();
    resetCacheManager();
  });

  test('moves both balances and links the history', async () => {
    const saved = await world.create('bank', 'policy', '300');

    expect(world.balances()).toMatchObject({ bank: 700, policy: 500 });
    expect(saved.balance_updates).toMatchObject({
      from: { account_id: world.ids.bank, moved: true },
      to: { account_id: world.ids.policy, moved: true },
    });
    expect(world.links(saved.id)).toEqual([
      {
        account_id: world.ids.bank,
        balance: '700',
        balance_change: '-300',
        transfer_side: 'from',
      },
      {
        account_id: world.ids.policy,
        balance: '500',
        balance_change: '300',
        transfer_side: 'to',
      },
    ]);
  });

  test('lowers what is owed on a loan', async () => {
    await world.create('bank', 'loan', '300');
    expect(world.balances()).toMatchObject({ bank: 700, loan: 400 });
  });

  test('saves nothing when a balance cannot be written', async () => {
    world.raw.run(
      "CREATE TRIGGER refuse_history BEFORE INSERT ON account_history BEGIN SELECT RAISE(ABORT, 'refused'); END"
    );
    const before = world.balances();

    await expect(world.create('bank', 'policy', '300')).rejects.toThrow();

    expect(world.balances()).toEqual(before);
    expect(world.raw.query('SELECT COUNT(*) AS n FROM transactions').get()).toEqual({ n: 0 });
  });

  for (const [when, at, expected, moved] of [
    ['the day before the transfer', '2026-07-07T09:00:00Z', 600, true],
    ['the day of the transfer', '2026-07-08T09:00:00Z', 900, false],
    ['after the transfer', '2026-07-09T09:00:00Z', 900, false],
  ] as const) {
    test(`counts a balance recorded ${when} once`, async () => {
      await world.record('bank', '900', at);

      const saved = await world.create('bank', 'policy', '300');

      expect(world.balances()).toMatchObject({ bank: expected, policy: 500 });
      expect(saved.balance_updates).toMatchObject({ from: { moved }, to: { moved: true } });
    });
  }

  test('uses the day in the workspace time zone', async () => {
    world.raw.run(
      "INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value) VALUES ('tz', ?, 'timezone', 'Asia/Jakarta')",
      [world.workspaceId]
    );
    await world.record('bank', '900', '2026-07-07T18:00:00Z');

    await world.create('bank', 'policy', '300');

    expect(world.balance('bank')).toBe(900);
  });

  test('follows the balance entered last, not the one with the latest date', async () => {
    await world.record('bank', '900', '2026-07-09T09:00:00Z');
    await world.record('bank', '1100', '2026-06-30T09:00:00Z');

    await world.create('bank', 'policy', '300');

    expect(world.balance('bank')).toBe(800);
  });

  test('still sees a recorded balance behind a later transfer', async () => {
    await world.record('bank', '900', '2026-07-09T09:00:00Z');
    await world.create('bank', 'savings', '100', '2026-07-10');
    expect(world.balance('bank')).toBe(800);

    await world.create('bank', 'policy', '300', '2026-07-08');

    expect(world.balance('bank')).toBe(800);
  });

  test('sees a balance set by editing the account', async () => {
    await world.accounts.update(world.ids.bank, world.workspaceId, { balance: '900' });

    await world.create('bank', 'policy', '300');

    expect(world.balance('bank')).toBe(900);
  });

  for (const [when, date, owed, moved] of [
    ['on its opening day', '2026-07-05', 300, false],
    ['after its opening day', '2026-07-06', 200, true],
  ] as const) {
    test(`leaves a card to its own rule: paid ${when}`, async () => {
      const saved = await world.create('bank', 'card', '100', date);

      expect(world.balances()).toMatchObject({ bank: 900, card: owed });
      expect(saved.balance_updates.to.moved).toBe(moved);
      await world.remove(saved.id);
      expect(world.balances()).toMatchObject({ bank: 1000, card: 300 });
    });
  }

  test('an edit keeps a card payment that never moved the card marked as such', async () => {
    const saved = await world.create('bank', 'card', '100', '2026-07-05');
    const cardLink = () => world.links(saved.id).filter((row) => row.account_id === world.ids.card);
    const before = cardLink();

    await world.edit(saved.id, 'bank', 'card', '120', '2026-07-05');
    expect(world.balances()).toMatchObject({ bank: 880, card: 300 });
    expect(cardLink()).toEqual(before);

    await world.edit(saved.id, 'bank', 'card', '120', '2026-07-06');
    expect(world.balances()).toMatchObject({ bank: 880, card: 180 });
    await world.remove(saved.id);
    expect(world.balances()).toMatchObject({ bank: 1000, card: 300 });
  });

  for (const remove of ['remove', 'bulkRemove'] as const) {
    test(`${remove} takes back what moved`, async () => {
      const before = world.balances();
      const saved = await world.create('bank', 'policy', '300');
      await world[remove](saved.id);
      expect(world.balances()).toEqual(before);
    });
  }

  describe('when the source already counted it', () => {
    let id: string;
    beforeEach(async () => {
      await world.record('bank', '900', '2026-07-09T09:00:00Z');
      id = (await world.create('bank', 'policy', '300')).id;
    });

    for (const remove of ['remove', 'bulkRemove'] as const) {
      test(`${remove} changes only the other side`, async () => {
        await world[remove](id);
        expect(world.balances()).toMatchObject({ bank: 900, policy: 200 });
      });
    }

    test('an edit changes only the other side', async () => {
      await world.edit(id, 'bank', 'policy', '120');
      expect(world.balances()).toMatchObject({ bank: 900, policy: 320 });
    });

    test('an edit away from the account and back leaves it alone', async () => {
      await world.edit(id, 'savings', 'policy', '40');
      expect(world.balances()).toMatchObject({ bank: 900, savings: 10, policy: 240 });

      await world.edit(id, 'bank', 'policy', '300');
      expect(world.balances()).toMatchObject({ bank: 900, savings: 50, policy: 500 });
    });
  });

  test('nothing moves, then or on delete, when both sides already counted it', async () => {
    await world.record('bank', '900');
    await world.record('policy', '500');

    const saved = await world.create('bank', 'policy', '300');
    expect(world.balances()).toMatchObject({ bank: 900, policy: 500 });
    await world.remove(saved.id);
    expect(world.balances()).toMatchObject({ bank: 900, policy: 500 });
  });
});
