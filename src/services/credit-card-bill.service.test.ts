import { beforeEach, describe, expect, it } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner, type MemoryDb } from '@/db/test-helpers/memory-db';
import { closedCycles, cycleContaining } from '@/lib/finance/card-cycles';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedTransaction,
} from './test-helpers/money-fixtures';
import { AccountService } from './account.service';
import { CreditCardBillService } from './credit-card-bill.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import { ServiceError } from './service-errors';
import { TransferService } from './transfer.service';

const terms = { statementDay: 17, dueDay: 2 };
const utcDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('CreditCardBillService', () => {
  let memory: MemoryDb;
  let bills: CreditCardBillService;
  let accounts: AccountService;
  let todayIso: string;

  const makeCard = (id: string, currency = 'IDR') => {
    seedAccount(memory.raw, id, { balance: '0', currency, accountClass: 'debt' });
    memory.raw.run(
      `UPDATE accounts SET type = 'credit_card', statement_day = ?, due_day = ? WHERE id = ?`,
      [terms.statementDay, terms.dueDay, id]
    );
  };

  beforeEach(async () => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    bills = new CreditCardBillService(memory.db);
    accounts = new AccountService(memory.db);
    todayIso = await new WorkspaceMetaService(memory.db).getWorkspaceToday(FIXTURE_WORKSPACE);
    seedAccount(memory.raw, 'bank', { balance: '9000000', currency: 'IDR' });
  });

  it('records a payment against the bill it names and shows what is left', async () => {
    makeCard('card');
    const lastClosed = closedCycles(todayIso, terms, 1)[0]!;
    seedTransaction(memory.raw, 'groceries', {
      amount: '750000.50',
      accountId: 'card',
      currency: 'IDR',
      date: utcDay(lastClosed.startDate),
    });
    seedTransaction(memory.raw, 'refund', {
      amount: '50000.50',
      accountId: 'card',
      type: 'income',
      currency: 'IDR',
      date: utcDay(lastClosed.statementDate),
    });

    await accounts.transfer('bank', 'card', '300000', FIXTURE_WORKSPACE, {
      createdByUserId: FIXTURE_USER,
      cardStatementDate: lastClosed.statementDate,
    });

    const [card] = (await bills.listStatements(FIXTURE_WORKSPACE)).cards;
    expect(card?.currency).toBe('IDR');
    expect(card?.bills.at(-1)).toMatchObject({
      statementDate: lastClosed.statementDate,
      dueDate: lastClosed.dueDate,
      total: '700000.00',
      paid: '300000.00',
      remaining: '400000.00',
      status: 'partial',
    });
    const stored = memory.raw
      .query(`SELECT card_statement_date AS link FROM transactions WHERE type = 'transfer'`)
      .get() as { link: string };
    expect(stored.link).toBe(lastClosed.statementDate);
  });

  it('counts the open cycle as spending so far, not as a bill', async () => {
    makeCard('card');
    seedTransaction(memory.raw, 'coffee', {
      amount: '45000',
      accountId: 'card',
      currency: 'IDR',
      date: utcDay(todayIso),
    });

    const [card] = (await bills.listStatements(FIXTURE_WORKSPACE)).cards;
    expect(card?.bills).toEqual([]);
    expect(card?.openCycle).toMatchObject({
      statementDate: cycleContaining(todayIso, terms).statementDate,
      total: '45000.00',
    });
  });

  it('keeps each card in its own currency and leaves cards without terms out', async () => {
    makeCard('card-usd', 'USD');
    seedAccount(memory.raw, 'card-plain', { currency: 'IDR', accountClass: 'debt' });
    memory.raw.run(`UPDATE accounts SET type = 'credit_card' WHERE id = 'card-plain'`);

    const { cards } = await bills.listStatements(FIXTURE_WORKSPACE);
    expect(cards.map((card) => [card.accountId, card.currency])).toEqual([['card-usd', 'USD']]);
  });

  it('refuses a payment for a statement the card has not closed', async () => {
    makeCard('card');
    const open = cycleContaining(todayIso, terms);

    const attempt = accounts.transfer('bank', 'card', '1000', FIXTURE_WORKSPACE, {
      createdByUserId: FIXTURE_USER,
      cardStatementDate: open.statementDate,
    });
    await expect(attempt).rejects.toBeInstanceOf(ServiceError);
  });

  it('refuses a bill link on an account that is not a card', async () => {
    seedAccount(memory.raw, 'savings', { currency: 'IDR' });
    const lastClosed = closedCycles(todayIso, terms, 1)[0]!;

    const attempt = accounts.transfer('bank', 'savings', '1000', FIXTURE_WORKSPACE, {
      createdByUserId: FIXTURE_USER,
      cardStatementDate: lastClosed.statementDate,
    });
    await expect(attempt).rejects.toBeInstanceOf(ServiceError);
  });

  it('starts bills from the day the terms are set and refuses a half-set pair', async () => {
    const card = await accounts.create({
      workspace_id: FIXTURE_WORKSPACE,
      created_by_user_id: FIXTURE_USER,
      name: 'Test Card',
      type: 'credit_card',
      balance: '0',
      currency: 'IDR',
      statement_day: 17,
      due_day: 2,
    });
    expect(card.card_bills_from).toBe(todayIso);
    seedTransaction(memory.raw, 'old-purchase', {
      amount: '90000',
      accountId: card.id,
      currency: 'IDR',
      date: utcDay(closedCycles(todayIso, terms, 2)[0]!.startDate),
    });
    expect((await bills.listStatements(FIXTURE_WORKSPACE)).cards[0]?.bills).toEqual([]);

    await expect(
      accounts.update(card.id, FIXTURE_WORKSPACE, { statement_day: null })
    ).rejects.toBeInstanceOf(ServiceError);
    await accounts.update(card.id, FIXTURE_WORKSPACE, { type: 'loan' });
    const loan = memory.raw
      .query('SELECT statement_day, due_day, card_bills_from FROM accounts WHERE id = ?')
      .get(card.id);
    expect(loan).toEqual({ statement_day: null, due_day: null, card_bills_from: null });
  });

  it('drops the bill link when a payment is moved to another account', async () => {
    makeCard('card');
    seedAccount(memory.raw, 'savings', { currency: 'IDR' });
    const lastClosed = closedCycles(todayIso, terms, 1)[0]!;
    const { transactionId } = await accounts.transfer('bank', 'card', '1000', FIXTURE_WORKSPACE, {
      createdByUserId: FIXTURE_USER,
      cardStatementDate: lastClosed.statementDate,
    });

    await new TransferService(memory.db).update(transactionId, FIXTURE_WORKSPACE, FIXTURE_USER, {
      fromAccountId: 'bank',
      toAccountId: 'savings',
      amount: '1000',
    });
    const row = memory.raw
      .query('SELECT card_statement_date AS link FROM transactions WHERE id = ?')
      .get(transactionId) as { link: string | null };
    expect(row.link).toBeNull();
  });
});
