import { beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TransferService } from '@/services/transfer.service';
import {
  createFinanceFixture,
  type FinanceFixture,
} from '@/services/test-helpers/finance-fixtures';

const MIGRATION = resolve(process.cwd(), 'drizzle/sqlite/0023_transfer_balance_links.sql');
const BACKFILL = readFileSync(MIGRATION, 'utf8').split('--> statement-breakpoint').at(-1)!;
const AT = 1_760_000_000;

describe('0023_transfer_balance_links', () => {
  let fixture: FinanceFixture;
  let bank: string;
  let wallet: string;
  let loan: string;
  let balances: Map<string, number>;

  beforeEach(() => {
    fixture = createFinanceFixture();
    bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' });
    wallet = fixture.addAccount({ name: 'Wallet', type: 'e_wallet', balance: '500' });
    loan = fixture.addAccount({ name: 'Loan', type: 'loan', balance: '700' });
    balances = new Map([
      [bank, 1000],
      [wallet, 500],
      [loan, 700],
    ]);
  });

  const run = () => fixture.memory.raw.run(BACKFILL);
  const transfer = (from: string, to: string, amount: string, createdAt: number) => {
    const id = fixture.addTransaction({
      type: 'transfer',
      amount,
      date: '2025-10-09',
      accountId: from,
      toAccountId: to,
    });
    fixture.memory.raw.run('UPDATE transactions SET created_at = ? WHERE id = ?', [createdAt, id]);
    return id;
  };
  const moved = (from: string, to: string, amount: number, at: number) => {
    for (const [account, change, note] of [
      [from, from === loan ? amount : -amount, 'Transfer to X'],
      [to, to === loan ? -amount : amount, 'Transfer from Y'],
    ] as const) {
      const balance = balances.get(account)! + change;
      balances.set(account, balance);
      fixture.memory.raw.run(
        'INSERT INTO account_history (id, account_id, balance, notes, recorded_at) VALUES (?, ?, ?, ?, ?)',
        [crypto.randomUUID(), account, String(balance), note, at]
      );
    }
  };
  const audit = (id: string, oldValue: string) =>
    fixture.memory.raw.run(
      `INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id, old_value, created_at)
       VALUES (?, ?, ?, 'update', 'transaction', ?, ?, ?)`,
      [crypto.randomUUID(), fixture.workspaceId, fixture.userId, id, oldValue, AT + 60]
    );
  const links = (id: string) =>
    Object.fromEntries(
      (
        fixture.memory.raw
          .query('SELECT account_id, balance_change FROM account_history WHERE transaction_id = ?')
          .all(id) as Array<{ account_id: string; balance_change: string }>
      ).map((row) => [row.account_id, Number(row.balance_change)])
    );

  it('links a transfer to the history rows written in the same second', () => {
    const id = transfer(bank, wallet, '300', AT);
    moved(bank, wallet, 300, AT);

    run();

    expect(links(id)).toEqual({ [bank]: -300, [wallet]: 300 });
  });

  it('reads a debt account as money owed', () => {
    const id = transfer(bank, loan, '300', AT);
    moved(bank, loan, 300, AT);

    run();

    expect(links(id)).toEqual({ [bank]: -300, [loan]: -300 });
  });

  it('keeps the direction money moved in when the account changed type later', () => {
    const id = transfer(bank, loan, '300', AT);
    moved(bank, loan, 300, AT);
    fixture.memory.raw.run(
      "UPDATE accounts SET type = 'other', account_class = 'non_liquid' WHERE id = ?",
      [loan]
    );

    run();

    expect(links(id)).toEqual({ [bank]: -300, [loan]: -300 });
  });

  it('links a transfer written just after its history, as releases before 0.34 did', () => {
    const id = transfer(bank, wallet, '300', AT + 1);
    moved(bank, wallet, 300, AT);

    run();

    expect(links(id)).toEqual({ [bank]: -300, [wallet]: 300 });
  });

  for (const gap of [-600, 0, 1]) {
    it(`leaves a transfer that moved nothing unlinked, ${gap} seconds from a real one`, () => {
      const other = transfer(bank, wallet, '40', AT + gap);
      const real = transfer(bank, wallet, '300', AT);
      moved(bank, wallet, 300, AT);

      run();

      expect(links(other)).toEqual({});
      expect(links(real)).toEqual({ [bank]: -300, [wallet]: 300 });
    });
  }

  it('keeps transfers of one second apart, with the same amount or not', () => {
    const ids = ['100', '200', '200'].map((amount) => {
      const id = transfer(bank, wallet, amount, AT);
      moved(bank, wallet, Number(amount), AT);
      return id;
    });

    run();

    expect(ids.map(links)).toEqual(
      [100, 200, 200].map((amount) => ({ [bank]: -amount, [wallet]: amount }))
    );
  });

  it('records what moved at first when the row was changed later without moving balances', () => {
    const id = transfer(bank, loan, '50', AT);
    moved(bank, wallet, 300, AT);
    audit(id, JSON.stringify({ amount: '300', to_account_id: wallet }));

    run();

    expect(links(id)).toEqual({ [bank]: -300, [wallet]: 300 });
  });

  it('corrects a row whose accounts were swapped later without moving balances', async () => {
    const id = transfer(wallet, bank, '300', AT);
    moved(bank, wallet, 300, AT);
    audit(id, JSON.stringify({ account_id: bank, to_account_id: wallet }));
    const { raw, db } = fixture.memory;
    raw.run('UPDATE accounts SET balance = ? WHERE id = ?', ['700', bank]);
    raw.run('UPDATE accounts SET balance = ? WHERE id = ?', ['800', wallet]);
    run();
    const save = (amount: string) =>
      new TransferService(db).update(id, fixture.workspaceId, fixture.userId, {
        fromAccountId: wallet,
        toAccountId: bank,
        amount,
      });
    const stored = () =>
      [bank, wallet].map((account) =>
        Number(
          (
            raw.query('SELECT balance FROM accounts WHERE id = ?').get(account) as {
              balance: string;
            }
          ).balance
        )
      );

    await save('300');
    expect(stored()).toEqual([1300, 200]);
    await save('100');
    expect(stored()).toEqual([1100, 400]);
  });

  it('trusts the balances over the row when the audit entry is missing or unreadable', () => {
    const id = transfer(bank, wallet, '50', AT);
    moved(bank, wallet, 300, AT);
    audit(id, '{"amount":"30');

    run();

    expect(links(id)).toEqual({ [bank]: -300, [wallet]: 300 });
  });

  it('leaves an edited exchange to its own amounts', () => {
    const id = transfer(bank, wallet, '300', AT);
    fixture.memory.raw.run(
      "UPDATE transactions SET to_amount = '20', to_currency = 'USD' WHERE id = ?",
      [id]
    );
    moved(bank, wallet, 300, AT);
    audit(id, JSON.stringify({ to_amount: '19' }));

    run();

    expect(links(id)).toEqual({});
  });
});
