import { beforeEach, describe, expect, it } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { FIXTURE_USER, FIXTURE_WORKSPACE, seedAccount } from './test-helpers/money-fixtures';
import { AccountService } from './account.service';

describe('AccountService currency and category filters', () => {
  let memory: MemoryDb;
  let service: AccountService;

  function setCategory(accountId: string, categoryId: string): void {
    memory.raw.run('UPDATE accounts SET category_id = ? WHERE id = ?', [categoryId, accountId]);
  }

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    const { raw } = memory;
    seedWorkspaceOwner(raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    for (const id of ['cat-cash', 'cat-bonds', 'cat-gold']) {
      raw.run(
        `INSERT INTO account_categories (id, workspace_id, created_by_user_id, name)
         VALUES (?, ?, ?, ?)`,
        [id, FIXTURE_WORKSPACE, FIXTURE_USER, id]
      );
    }
    seedAccount(raw, 'idr-cash', { currency: 'IDR' });
    seedAccount(raw, 'usd-cash', { currency: 'USD' });
    seedAccount(raw, 'idr-bonds', { currency: 'IDR' });
    seedAccount(raw, 'eur-gold', { currency: 'EUR' });
    setCategory('idr-cash', 'cat-cash');
    setCategory('usd-cash', 'cat-cash');
    setCategory('idr-bonds', 'cat-bonds');
    setCategory('eur-gold', 'cat-gold');
    service = new AccountService(memory.db);
  });

  const ids = (accounts: Array<{ id: string }>) => accounts.map((account) => account.id).sort();

  it('keeps accounts in any of the chosen currencies', async () => {
    const accounts = await service.findAll(FIXTURE_WORKSPACE, { currencies: ['IDR', 'USD'] });

    expect(ids(accounts)).toEqual(['idr-bonds', 'idr-cash', 'usd-cash']);
  });

  it('keeps accounts in any of the chosen categories, combined with currencies', async () => {
    const accounts = await service.findAll(FIXTURE_WORKSPACE, {
      category_ids: ['cat-cash', 'cat-gold'],
      currencies: ['IDR', 'EUR'],
    });

    expect(ids(accounts)).toEqual(['eur-gold', 'idr-cash']);
  });

  it('applies the same filters to a past month snapshot', async () => {
    const now = new Date();
    const snapshot = await service.getSnapshotForMonth(
      FIXTURE_WORKSPACE,
      now.getFullYear(),
      now.getMonth() + 1,
      { category_ids: ['cat-bonds'] }
    );

    expect(ids(snapshot)).toEqual(['idr-bonds']);
  });
});
