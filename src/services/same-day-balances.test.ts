import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { CreditCardBillService } from './credit-card-bill.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture } from './test-helpers/finance-fixtures';
import { TransactionService } from './transaction.service';
import { TransferService } from './transfer.service';
import type { TransferSide } from './transfer-balances';

const TODAY = '2030-07-08';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function createWorld() {
  const fixture = createFinanceFixture('ws-same-day');
  const { workspaceId, userId } = fixture;
  const { db, raw } = fixture.memory;
  const accounts = new AccountService(db);
  const transactions = new TransactionService(db);
  const owner = { workspace_id: workspaceId, created_by_user_id: userId, currency: 'IDR' as const };
  const bank = await accounts.create({
    ...owner,
    name: 'Bank',
    type: 'bank_account',
    balance: '1000',
  });
  const card = await accounts.create({
    ...owner,
    name: 'Card',
    type: 'credit_card',
    balance: '500',
    statement_day: 5,
    due_day: 20,
  });
  const savings = await accounts.create({
    ...owner,
    name: 'Savings',
    type: 'bank_account',
    balance: '0',
  });
  const income = fixture.addCategory({ name: 'Refunds', type: 'income' });
  const groceries = fixture.addCategory({ name: 'Groceries', type: 'expense' });
  const entry = (
    type: 'income' | 'expense',
    amount: string,
    includedIn?: TransferSide[],
    date = TODAY,
    asksAboutSameDay = false
  ) =>
    transactions.create(
      {
        ...owner,
        type,
        amount,
        account_id: card.id,
        category_id: type === 'income' ? income : groceries,
        transaction_date: day(date),
        description: type,
      },
      { alreadyIncludedIn: includedIn, asksAboutSameDay }
    );
  return {
    accounts,
    transactions,
    transfers: new TransferService(db),
    bills: new CreditCardBillService(db),
    workspaceId,
    userId,
    bank: bank.id,
    card: card.id,
    savings: savings.id,
    entry,
    pay: (amount: string, alreadyIncludedIn?: TransferSide[], key?: string) =>
      accounts.transfer(bank.id, card.id, amount, workspaceId, {
        createdByUserId: userId,
        alreadyIncludedIn,
        retry: key ? { key, userId } : undefined,
      }),
    balances: () => {
      const read = (id: string) =>
        Number(
          (raw.query('SELECT balance FROM accounts WHERE id = ?').get(id) as { balance: string })
            .balance
        );
      return { bank: read(bank.id), card: read(card.id) };
    },
  };
}

describe('money moved on the day a balance was entered', () => {
  let world: Awaited<ReturnType<typeof createWorld>>;

  beforeEach(async () => {
    resetCacheManager();
    setSystemTime(new Date(`${TODAY}T05:00:00.000Z`));
    world = await createWorld();
  });
  afterEach(() => {
    setSystemTime();
  });

  test('a card payment lowers both sides unless the person says otherwise', async () => {
    await world.pay('200');
    expect(world.balances()).toEqual({ bank: 800, card: 300 });
  });

  for (const [included, expected] of [
    [['from'], { bank: 1000, card: 300 }],
    [['to'], { bank: 800, card: 500 }],
    [['from', 'to'], { bank: 1000, card: 500 }],
  ] as const) {
    test(`leaves ${included.join(' and ')} alone when that balance already includes it`, async () => {
      const { transactionId } = await world.pay('200', [...included]);
      expect(world.balances()).toEqual(expected);

      await world.transactions.delete(transactionId, world.workspaceId, world.userId);
      expect(world.balances()).toEqual({ bank: 1000, card: 500 });
    });
  }

  test('deleting and editing a payment that moved both sides follows both', async () => {
    const { transactionId } = await world.pay('200');
    await world.transfers.update(transactionId, world.workspaceId, world.userId, {
      fromAccountId: world.bank,
      toAccountId: world.card,
      amount: '150',
    });
    expect(world.balances()).toEqual({ bank: 850, card: 350 });
    await world.transactions.delete(transactionId, world.workspaceId, world.userId);
    expect(world.balances()).toEqual({ bank: 1000, card: 500 });
  });

  test('an edit can take back the assumption about the card', async () => {
    const { transactionId } = await world.pay('200', ['to']);
    await world.transfers.update(transactionId, world.workspaceId, world.userId, {
      fromAccountId: world.bank,
      toAccountId: world.card,
      amount: '200',
      alreadyIncludedIn: [],
    });
    expect(world.balances()).toEqual({ bank: 800, card: 300 });
  });

  test('entries already in the card balance stay in it after a payment that is not', async () => {
    await world.entry('expense', '90');
    expect(world.balances().card).toBe(500);
    const owedLastMonth = () =>
      world.accounts.getLastBalanceBefore(world.card, world.workspaceId, 2030, 7);
    expect(await owedLastMonth()).toBe('410.00');
    await world.pay('200');
    expect(world.balances().card).toBe(300);
    expect(await owedLastMonth()).toBe('410.00');
  });

  test('a balance entered after the payment wins again', async () => {
    await world.pay('200');
    await world.accounts.updateBalance(world.card, world.workspaceId, { balance: '320' });
    expect(world.balances().card).toBe(320);
  });

  test('refuses to call a payment included in a balance entered on another day', async () => {
    setSystemTime(new Date('2030-07-09T05:00:00.000Z'));
    await expect(world.pay('200', ['to'])).rejects.toBeInstanceOf(ServiceError);
    expect(world.balances()).toEqual({ bank: 1000, card: 500 });
  });

  test('a repeated press counts once, and a changed choice is refused', async () => {
    await world.pay('200', ['from'], 'press-1');
    await world.pay('200', ['from'], 'press-1');
    expect(world.balances()).toEqual({ bank: 1000, card: 300 });
    await expect(world.pay('200', [], 'press-1')).rejects.toBeInstanceOf(ServiceError);
    expect(world.balances()).toEqual({ bank: 1000, card: 300 });
  });

  test('money back on a card lowers what is owed, or not when already included', async () => {
    await world.entry('income', '60', ['from']);
    expect(world.balances().card).toBe(500);
    await world.entry('income', '60', []);
    expect(world.balances().card).toBe(440);
  });

  test('the form route saves nothing until the same-day question is answered', async () => {
    const attempt = world.accounts.transfer(world.bank, world.card, '200', world.workspaceId, {
      createdByUserId: world.userId,
      asksAboutSameDay: true,
    });
    await expect(attempt).rejects.toThrow('say whether it already includes this money');
    expect(world.balances()).toEqual({ bank: 1000, card: 500 });
  });

  test('the form route saves no refund until the same-day question is answered', async () => {
    const refund = (alreadyIncludedIn?: TransferSide[]) =>
      world.entry('income', '60', alreadyIncludedIn, TODAY, true);
    await expect(refund()).rejects.toThrow('say whether it already includes this money');
    expect(world.balances().card).toBe(500);
    await refund([]);
    expect(world.balances().card).toBe(440);
  });

  test('the edit route saves no new assumption about a card without an answer', async () => {
    const { transactionId } = await world.pay('200', []);
    const edit = (change: {
      toAccountId?: string;
      transactionDate?: Date;
      alreadyIncludedIn?: TransferSide[];
    }) =>
      world.transfers.update(transactionId, world.workspaceId, world.userId, {
        fromAccountId: world.bank,
        toAccountId: world.card,
        amount: '200',
        asksAboutSameDay: true,
        ...change,
      });
    await edit({ toAccountId: world.savings });
    expect(world.balances()).toEqual({ bank: 800, card: 500 });
    await edit({ toAccountId: world.card });
    expect(world.balances()).toEqual({ bank: 800, card: 300 });

    await edit({ alreadyIncludedIn: ['to'] });
    await edit({});
    expect(world.balances().card).toBe(500);

    await edit({ toAccountId: world.savings });
    for (const date of [TODAY, '2030-07-01']) {
      await expect(edit({ toAccountId: world.card, transactionDate: day(date) })).rejects.toThrow(
        'say whether it already includes this money'
      );
    }
    await edit({
      toAccountId: world.card,
      transactionDate: day('2030-07-01'),
      alreadyIncludedIn: ['to'],
    });
    expect(world.balances()).toEqual({ bank: 800, card: 500 });
  });

  test('the form route saves no backdated refund without an answer', async () => {
    const refund = (alreadyIncludedIn?: TransferSide[]) =>
      world.entry('income', '60', alreadyIncludedIn, '2030-07-01', true);
    await expect(refund()).rejects.toThrow('say whether it already includes this money');
    await refund(['from']);
    expect(world.balances().card).toBe(500);
  });

  for (const order of ['ticked first', 'unticked first']) {
    test(`two payments of one day keep their own answers, ${order}`, async () => {
      const pays = [() => world.pay('300', ['from', 'to']), () => world.pay('200', ['from'])];
      const [first, second] = order === 'ticked first' ? pays : pays.reverse();
      const saved = [await first!(), await second!()];
      expect(world.balances().card).toBe(300);

      const ticked = saved[order === 'ticked first' ? 0 : 1]!;
      const unticked = saved[order === 'ticked first' ? 1 : 0]!;
      await world.transactions.delete(ticked.transactionId, world.workspaceId, world.userId);
      expect(world.balances().card).toBe(300);
      await world.transactions.delete(unticked.transactionId, world.workspaceId, world.userId);
      expect(world.balances().card).toBe(500);
    });
  }

  test('an edit can add a forgotten tick, and a new date keeps the answer', async () => {
    const { transactionId } = await world.pay('200');
    const edit = (change: { alreadyIncludedIn?: TransferSide[]; transactionDate?: Date }) =>
      world.transfers.update(transactionId, world.workspaceId, world.userId, {
        fromAccountId: world.bank,
        toAccountId: world.card,
        amount: '200',
        ...change,
      });
    await edit({ transactionDate: day('2030-07-05') });
    expect(world.balances()).toEqual({ bank: 800, card: 300 });
    await edit({ transactionDate: day(TODAY), alreadyIncludedIn: ['to'] });
    expect(world.balances()).toEqual({ bank: 800, card: 500 });
    expect(await world.transfers.savedAnswer(transactionId, world.workspaceId)).toEqual({
      fromAccountId: world.bank,
      toAccountId: world.card,
      transactionDate: TODAY,
      alreadyIncludedIn: ['to'],
    });
    await edit({ alreadyIncludedIn: [] });
    expect(world.balances()).toEqual({ bank: 800, card: 300 });
    expect(
      (await world.transfers.savedAnswer(transactionId, world.workspaceId)).alreadyIncludedIn
    ).toEqual([]);
  });

  test('without an answer an entry of the day stays in the balance, also after an unticked one', async () => {
    await world.pay('100');
    const saved = await world.entry('income', '50');
    expect(world.balances().card).toBe(400);
    expect(saved).toMatchObject({ balance_updates: { from: { moved: false } } });
  });

  test('a refund with an answer can be edited and deleted', async () => {
    const saved = await world.entry('income', '50', []);
    expect(saved).toMatchObject({ balance_updates: { from: { moved: true } } });
    const history = await world.accounts.getHistory(world.card, world.workspaceId);
    expect(history.map(({ notes }) => notes)).toEqual([null]);
    await world.transactions.update(saved!.id, world.workspaceId, { amount: '80' }, world.userId);
    expect(world.balances().card).toBe(420);
    await world.transactions.delete(saved!.id, world.workspaceId, world.userId);
    expect(world.balances().card).toBe(500);
  });

  test('deleting an old payment leaves a balance entered after it alone', async () => {
    const { transactionId } = await world.pay('200');
    await world.accounts.update(world.card, world.workspaceId, { balance: '310' });
    await world.transactions.delete(transactionId, world.workspaceId, world.userId);
    expect(world.balances().card).toBe(310);
  });

  test('the unpaid part of the next bill is the whole balance once older debt is paid', async () => {
    await world.pay('100');
    setSystemTime(new Date('2030-07-20T05:00:00.000Z'));
    await world.entry('expense', '300', undefined, '2030-07-20');
    await world.pay('450');
    setSystemTime(new Date('2030-08-06T05:00:00.000Z'));

    const [card] = (await world.bills.listStatements(world.workspaceId)).cards;
    expect(card?.bills.map(({ paid, remaining }) => [paid, remaining])).toEqual([
      ['50.00', '250.00'],
    ]);
    expect(world.balances().card).toBe(250);
  });
});
