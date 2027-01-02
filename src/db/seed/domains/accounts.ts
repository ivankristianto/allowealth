import { SEEDER_CONFIG } from '../config';
/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { db } from '@/db';
import {
  accounts,
  accountHistory,
  accountUpdateReminders,
  accountSnapshots,
  accountSnapshotItems,
  accountSchedules,
  transactions,
} from '@/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { deriveAccountClass } from '@/lib/types/account';
import { seedId, seedRandom, seedNow } from '../lib/run';
import { daysAgo, SEED_TIME_HOUR, type SeedMonth } from '../lib/dates';
import { amt, roundAmount } from '../lib/amounts';
import { SNAPSHOT_GROWTH_RATE } from '../config';
import {
  getPaymentAccounts,
  getLoanAccounts,
  getAccountTypes,
  type AccountSeed,
} from '../data/accounts';

// Accounts created by the mom user
const MEMBER_OWNED_ACCOUNTS = new Set([
  'GoPay',
  'OVO',
  'Mandiri Credit Card',
  'CIMB - 4410',
  'BCA Deposit - 9912',
  'Car Loan - Innova',
]);

const getAllAccounts = (): AccountSeed[] => [
  ...getPaymentAccounts(),
  ...getLoanAccounts(),
  ...getAccountTypes(),
];

const seedAmount = (amount: number, account: AccountSeed) =>
  amt(amount, account.currency, account.baseScale ?? 'primary');

function calculateHistoricalBalance(
  accountConfig: AccountSeed,
  monthsAgo: number,
  variationRatio: number
): number {
  const isDebtAccount = deriveAccountClass(accountConfig.type) === 'debt';

  if (accountConfig.type === 'time_deposit') return accountConfig.balance;

  if (isDebtAccount) {
    const debtFactor = 1 + monthsAgo * 0.04;
    return accountConfig.balance * debtFactor * variationRatio;
  }

  const assetFactor = Math.max(0.7, 1 - monthsAgo * 0.03);
  return accountConfig.balance * assetFactor * variationRatio;
}

export async function seedAccounts(
  workspaceId: string,
  userId: string,
  memberUserId: string,
  accountCategoryMap: Map<string, string>,
  monthsToSeed: SeedMonth[]
): Promise<Map<string, string>> {
  console.log('💰 Seeding accounts...');

  const accountMap = new Map<string, string>();
  const now = seedNow();
  const firstMonth = monthsToSeed[0];
  const createdAt = firstMonth
    ? new Date(Date.UTC(firstMonth.year, firstMonth.month - 1, 1, SEED_TIME_HOUR, 0, 0, 0))
    : daysAgo(90);
  const billsFrom = createdAt.toISOString().slice(0, 10);

  const ownerFor = (name: string) => (MEMBER_OWNED_ACCOUNTS.has(name) ? memberUserId : userId);

  for (const account of getAllAccounts()) {
    const id = seedId();
    const hasCardTerms = account.statementDay !== undefined && account.dueDay !== undefined;
    await db.insert(accounts).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: ownerFor(account.name),
      name: account.name,
      type: account.type,
      account_class: deriveAccountClass(account.type),
      category_id: accountCategoryMap.get(account.customCategory ?? account.type) || null,
      balance: seedAmount(account.balance, account),
      initial_balance: seedAmount(account.initialBalance ?? account.balance, account),
      currency: account.currency,
      is_cash_account: account.is_cash_account ?? false,
      credit_limit:
        account.credit_limit !== undefined ? seedAmount(account.credit_limit, account) : null,
      statement_day: hasCardTerms ? account.statementDay : null,
      due_day: hasCardTerms ? account.dueDay : null,
      card_bills_from: hasCardTerms ? billsFrom : null,
      last_updated: now,
      created_at: createdAt,
      updated_at: now,
    });
    accountMap.set(account.name, id);
  }

  // Add a closed test account for testing the closed accounts page
  const closedId = seedId();
  const closedCategoryId = accountCategoryMap.get('bank_account') || null;
  const closedAt = daysAgo(30);
  await db.insert(accounts).values({
    id: closedId,
    workspace_id: workspaceId,
    created_by_user_id: userId,
    name: 'Old Savings (Closed)',
    type: 'bank_account',
    account_class: deriveAccountClass('bank_account'),
    category_id: closedCategoryId,
    balance: '0',
    initial_balance: '0',
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: false,
    status: 'closed',
    closed_at: closedAt,
    closed_by_user_id: userId,
    last_updated: closedAt,
    created_at: daysAgo(400),
    updated_at: closedAt,
  });
  accountMap.set('Old Savings (Closed)', closedId);

  const memberCount = MEMBER_OWNED_ACCOUNTS.size;
  console.log(`✓ Created ${accountMap.size} accounts (${memberCount} owned by mom)`);
  return accountMap;
}

type LedgerRow = Pick<
  typeof transactions.$inferSelect,
  | 'id'
  | 'account_id'
  | 'to_account_id'
  | 'type'
  | 'amount'
  | 'to_amount'
  | 'transaction_date'
  | 'created_at'
>;

const toCents = (amount: string | null) => Math.round(Number(amount ?? '0') * 100);

function balanceChangeCents(row: LedgerRow, accountId: string, isDebt: boolean): number {
  const owedSign = isDebt ? -1 : 1;
  if (row.type === 'transfer') {
    if (row.to_account_id === accountId && row.account_id !== accountId) {
      return owedSign * toCents(row.to_amount ?? row.amount);
    }
    return row.account_id === accountId ? -owedSign * toCents(row.amount) : 0;
  }
  if (row.account_id !== accountId) return 0;
  return (row.type === 'income' ? 1 : -1) * owedSign * toCents(row.amount);
}

const BALANCE_FLOOR_STEP = { primary: 500_000, secondary: 100 } as const;

function lowestRunningCents(changes: Array<{ at: number; cents: number }>, openingCents: number) {
  let running = openingCents;
  let lowest = openingCents;
  for (const change of [...changes].sort((a, b) => a.at - b.at)) {
    running += change.cents;
    lowest = Math.min(lowest, running);
  }
  return lowest;
}

async function depositPlacementDates(): Promise<Map<string, string>> {
  const rows = await db
    .select({ accountId: accountSchedules.account_id, placedOn: accountSchedules.purchase_date })
    .from(accountSchedules)
    .innerJoin(accounts, eq(accounts.id, accountSchedules.account_id))
    .where(
      and(eq(accounts.type, 'time_deposit'), eq(accountSchedules.instrument_group, 'time_deposit'))
    );
  return new Map(rows.map((row) => [row.accountId, row.placedOn]));
}

const followsLedger = (account: AccountSeed) =>
  account.type !== 'loan' && deriveAccountClass(account.type) !== 'non_liquid';

export async function seedAccountHistory(
  accountMap: Map<string, string>,
  monthCount: number,
  options: { followLedger: boolean } = { followLedger: true }
): Promise<number> {
  console.log('📈 Seeding account history...');

  let historyCount = 0;
  const now = seedNow();
  const configs = new Map(getAllAccounts().map((account) => [account.name, account]));
  const depositPlacedOn = await depositPlacementDates();
  const ledger: LedgerRow[] = await db
    .select({
      id: transactions.id,
      account_id: transactions.account_id,
      to_account_id: transactions.to_account_id,
      type: transactions.type,
      amount: transactions.amount,
      to_amount: transactions.to_amount,
      transaction_date: transactions.transaction_date,
      created_at: transactions.created_at,
    })
    .from(transactions)
    .where(isNull(transactions.deleted_at))
    .orderBy(transactions.created_at, transactions.id);
  const accountNames = new Map([...accountMap].map(([name, id]) => [id, name]));

  for (const [accountName, accountId] of accountMap.entries()) {
    const accountConfig = configs.get(accountName);
    if (!accountConfig) continue;
    const isDebt = deriveAccountClass(accountConfig.type) === 'debt';
    const changes = ledger
      .map((row) => ({
        at: row.transaction_date.getTime(),
        cents: balanceChangeCents(row, accountId, isDebt),
      }))
      .filter((change) => change.cents !== 0);
    let currentCents = toCents(seedAmount(accountConfig.balance, accountConfig));
    if (options.followLedger && followsLedger(accountConfig)) {
      const netCents = changes.reduce((sum, change) => sum + change.cents, 0);
      const lowestCents = lowestRunningCents(changes, currentCents - netCents);
      const stepCents = toCents(
        seedAmount(BALANCE_FLOOR_STEP[accountConfig.baseScale ?? 'primary'], accountConfig)
      );
      if (lowestCents < stepCents) {
        currentCents += Math.ceil((stepCents - lowestCents) / stepCents) * stepCents;
      }
      await db
        .update(accounts)
        .set({
          balance: roundAmount(currentCents / 100, accountConfig.currency),
          initial_balance: roundAmount((currentCents - netCents) / 100, accountConfig.currency),
        })
        .where(eq(accounts.id, accountId));
    }

    const ledgerBalanceAt = (at: Date) =>
      roundAmount(
        (currentCents -
          changes
            .filter((change) => change.at > at.getTime())
            .reduce((sum, change) => sum + change.cents, 0)) /
          100,
        accountConfig.currency
      );
    const tracksLedger = options.followLedger && followsLedger(accountConfig);

    for (const row of ledger) {
      const leaving = row.account_id === accountId;
      if (row.type !== 'transfer' || (!leaving && row.to_account_id !== accountId)) continue;
      const cents = balanceChangeCents(row, accountId, isDebt);
      const otherName = accountNames.get((leaving ? row.to_account_id : row.account_id) ?? '');
      const monthsAgo =
        (now.getUTCFullYear() - row.created_at.getUTCFullYear()) * 12 +
        now.getUTCMonth() -
        row.created_at.getUTCMonth();
      await db.insert(accountHistory).values({
        id: seedId(),
        account_id: accountId,
        balance: tracksLedger
          ? ledgerBalanceAt(row.created_at)
          : seedAmount(calculateHistoricalBalance(accountConfig, monthsAgo, 1), accountConfig),
        notes: `Transfer ${leaving ? 'to' : 'from'} ${otherName}`,
        recorded_at: row.created_at,
        transaction_id: row.id,
        balance_change: roundAmount(cents / 100, accountConfig.currency),
        transfer_side: leaving ? 'from' : 'to',
      });
      historyCount++;
    }

    for (let monthsAgo = monthCount - 1; monthsAgo >= 0; monthsAgo--) {
      const monthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
      const lastDay = new Date(
        Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)
      ).getUTCDate();
      const days = monthsAgo <= 2 ? [15, lastDay] : [lastDay];
      const spread = monthsAgo <= 2 ? 0.02 : 0.03;

      for (const day of days) {
        const recordedAt = new Date(
          Date.UTC(
            monthDate.getUTCFullYear(),
            monthDate.getUTCMonth(),
            day,
            SEED_TIME_HOUR,
            0,
            0,
            0
          )
        );
        if (recordedAt > now) continue;
        const placedOn = depositPlacedOn.get(accountId);
        if (placedOn && recordedAt.toISOString().slice(0, 10) < placedOn) continue;

        const balance = tracksLedger
          ? ledgerBalanceAt(recordedAt)
          : seedAmount(
              calculateHistoricalBalance(
                accountConfig,
                monthsAgo,
                1 - spread + seedRandom() * spread * 2
              ),
              accountConfig
            );
        await db.insert(accountHistory).values({
          id: seedId(),
          account_id: accountId,
          balance,
          notes: null,
          recorded_at: recordedAt,
        });
        historyCount++;
      }
    }
  }

  console.log(`✓ Created ${historyCount} account history entries`);
  return historyCount;
}

export async function seedAccountUpdateReminders(
  workspaceId: string,
  userId: string,
  accountMap: Map<string, string>
): Promise<number> {
  console.log('🔔 Seeding account update reminders...');

  const now = seedNow();
  let reminderCount = 0;

  const investmentAccountIds = [
    'Jenius - 8812',
    'CIMB - 4410',
    'BCA Deposit - 9912',
    'Mandiri Deposit - 1122',
    'SBR012 Bond',
    'ORI023 Bond',
    'SR018 Sukuk',
    'Dividend Portfolio',
    'Sucorinvest Money Market Fund',
    'Schroder Dana Prestasi',
    'Batavia Dana Kas Maxima',
    'DBS - 5521',
    'Antam Gold 10g',
  ]
    .map((name) => accountMap.get(name))
    .filter((id): id is string => !!id);

  for (const accountId of investmentAccountIds) {
    await db.insert(accountUpdateReminders).values({
      id: seedId(),
      workspace_id: workspaceId,
      account_id: accountId,
      frequency: 'monthly',
      next_reminder: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
      created_by_user_id: userId,
      created_at: now,
    });
    reminderCount++;
  }

  const loanAccountIds = ['Home Mortgage - BSD', 'Car Loan - Innova']
    .map((name) => accountMap.get(name))
    .filter((id): id is string => !!id);

  for (const accountId of loanAccountIds) {
    await db.insert(accountUpdateReminders).values({
      id: seedId(),
      workspace_id: workspaceId,
      account_id: accountId,
      frequency: 'quarterly',
      next_reminder: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 1)),
      created_by_user_id: userId,
      created_at: now,
    });
    reminderCount++;
  }

  console.log(`✓ Created ${reminderCount} account update reminders`);
  return reminderCount;
}

/**
 * Seed account snapshots (monthly balance snapshots)
 */
export async function seedAccountSnapshots(
  workspaceId: string,
  userId: string,
  accountMap: Map<string, string>,
  months: SeedMonth[]
): Promise<number> {
  console.log('📸 Seeding account snapshots...');

  const now = seedNow();
  const snapshotAccounts = getAllAccounts().flatMap((account) => {
    const accountId = accountMap.get(account.name);
    return accountId ? [{ accountId, accountConfig: account }] : [];
  });

  let snapshotCount = 0;
  const depositPlacedOn = await depositPlacementDates();

  for (const { year, month } of months) {
    const snapshotDate = new Date(Date.UTC(year, month - 1, 1, SEED_TIME_HOUR, 0, 0, 0));
    const snapshotId = seedId();

    await db.insert(accountSnapshots).values({
      id: snapshotId,
      workspace_id: workspaceId,
      snapshot_date: snapshotDate,
      month,
      year,
      created_by_user_id: userId,
      created_at: snapshotDate,
    });

    // Get market growth factor (simulated - older months have lower values)
    const monthsAgo = (now.getUTCFullYear() - year) * 12 + (now.getUTCMonth() + 1 - month);
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    for (const { accountId, accountConfig } of snapshotAccounts) {
      const placedOn = depositPlacedOn.get(accountId);
      if (placedOn && placedOn > monthEnd) continue;
      if (placedOn) {
        await db.insert(accountSnapshotItems).values({
          id: seedId(),
          snapshot_id: snapshotId,
          account_id: accountId,
          balance: seedAmount(accountConfig.balance, accountConfig),
          currency: accountConfig.currency,
        });
        snapshotCount++;
        continue;
      }
      const isDebtAccount = deriveAccountClass(accountConfig.type) === 'debt';
      const trajectoryFactor = isDebtAccount
        ? 1 + monthsAgo * SNAPSHOT_GROWTH_RATE
        : Math.pow(1 + SNAPSHOT_GROWTH_RATE, -monthsAgo);
      const variationRatio = isDebtAccount ? 0.99 + seedRandom() * 0.02 : 0.95 + seedRandom() * 0.1;
      const snapshotBalance = accountConfig.balance * trajectoryFactor * variationRatio;

      await db.insert(accountSnapshotItems).values({
        id: seedId(),
        snapshot_id: snapshotId,
        account_id: accountId,
        balance: seedAmount(snapshotBalance, accountConfig),
        currency: accountConfig.currency,
      });
      snapshotCount++;
    }
  }

  console.log(`✓ Created ${months.length} snapshots with ${snapshotCount} items`);
  return snapshotCount;
}
