import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createFinanceFixture } from '@/services/test-helpers/finance-fixtures';

const MIGRATION = resolve(process.cwd(), 'drizzle/sqlite/0023_transfer_balance_links.sql');
const BACKFILL = readFileSync(MIGRATION, 'utf8').split('--> statement-breakpoint').at(-1)!;
const AT = 1_760_000_000;

function setup() {
  const fixture = createFinanceFixture();
  const { raw } = fixture.memory;
  const bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '0' });
  const wallet = fixture.addAccount({ name: 'Wallet', type: 'e_wallet', balance: '0' });
  const loan = fixture.addAccount({ name: 'Loan', type: 'loan', balance: '0' });

  const transfer = (from: string, to: string, amount: string, createdAt: number) => {
    const id = fixture.addTransaction({
      type: 'transfer',
      amount,
      date: '2025-10-09',
      accountId: from,
      toAccountId: to,
    });
    raw.run('UPDATE transactions SET created_at = ? WHERE id = ?', [createdAt, id]);
    return id;
  };
  const moved = (from: string, to: string, at: number) => {
    for (const [account, note] of [
      [from, 'Transfer to X'],
      [to, 'Transfer from Y'],
    ] as const) {
      raw.run(
        'INSERT INTO account_history (id, account_id, balance, notes, recorded_at) VALUES (?, ?, ?, ?, ?)',
        [crypto.randomUUID(), account, '0', note, at]
      );
    }
  };
  const edited = (id: string, old: Record<string, string>) =>
    raw.run(
      `INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id, old_value, created_at)
       VALUES (?, ?, ?, 'update', 'transaction', ?, ?, ?)`,
      [crypto.randomUUID(), fixture.workspaceId, fixture.userId, id, JSON.stringify(old), AT + 60]
    );
  const links = (id: string) =>
    Object.fromEntries(
      (
        raw
          .query('SELECT account_id, balance_change FROM account_history WHERE transaction_id = ?')
          .all(id) as Array<{ account_id: string; balance_change: string }>
      ).map((row) => [row.account_id, row.balance_change])
    );
  return { raw, bank, wallet, loan, transfer, moved, edited, links, run: () => raw.run(BACKFILL) };
}

describe('0023_transfer_balance_links', () => {
  it('links a transfer to the history rows written in the same second', () => {
    const { bank, wallet, transfer, moved, links, run } = setup();
    const id = transfer(bank, wallet, '300', AT);
    moved(bank, wallet, AT);

    run();

    expect(links(id)).toEqual({ [bank]: '-300', [wallet]: '300' });
  });

  it('reads a debt account as money owed', () => {
    const { bank, loan, transfer, moved, links, run } = setup();
    const id = transfer(bank, loan, '300', AT);
    moved(bank, loan, AT);

    run();

    expect(links(id)).toEqual({ [bank]: '-300', [loan]: '-300' });
  });

  it('links a transfer written just after its history, as releases before 0.34 did', () => {
    const { bank, wallet, transfer, moved, links, run } = setup();
    const id = transfer(bank, wallet, '300', AT + 1);
    moved(bank, wallet, AT);

    run();

    expect(links(id)).toEqual({ [bank]: '-300', [wallet]: '300' });
  });

  it('leaves an imported transfer unlinked, even beside a real one', () => {
    const { bank, wallet, transfer, moved, links, run } = setup();
    const imported = transfer(bank, wallet, '300', AT - 600);
    const real = transfer(bank, wallet, '300', AT);
    moved(bank, wallet, AT);

    run();

    expect(links(imported)).toEqual({});
    expect(links(real)).toEqual({ [bank]: '-300', [wallet]: '300' });
  });

  it('keeps two transfers of one second apart', () => {
    const { bank, wallet, transfer, moved, links, run } = setup();
    const first = transfer(bank, wallet, '100', AT);
    moved(bank, wallet, AT);
    const second = transfer(bank, wallet, '200', AT);
    moved(bank, wallet, AT);

    run();

    expect(links(first)).toEqual({ [bank]: '-100', [wallet]: '100' });
    expect(links(second)).toEqual({ [bank]: '-200', [wallet]: '200' });
  });

  it('records what moved at first when the row was changed later without moving balances', () => {
    const { bank, wallet, loan, transfer, moved, edited, links, run } = setup();
    const id = transfer(bank, loan, '50', AT);
    moved(bank, wallet, AT);
    edited(id, { amount: '300', to_account_id: wallet });

    run();

    expect(links(id)).toEqual({ [bank]: '-300', [wallet]: '300' });
  });

  it('leaves an edited exchange to its own amounts', () => {
    const { raw, bank, wallet, transfer, moved, edited, links, run } = setup();
    const id = transfer(bank, wallet, '300', AT);
    raw.run("UPDATE transactions SET to_amount = '20', to_currency = 'USD' WHERE id = ?", [id]);
    moved(bank, wallet, AT);
    edited(id, { to_amount: '19' });

    run();

    expect(links(id)).toEqual({});
  });
});
