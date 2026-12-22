/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { randomBytes } from 'node:crypto';
import { db } from '@/db';
import { enforceWipeGuard, parseWipeFlags, resolveDatabasePath } from '@/db/wipe-guard';
import { sql } from 'drizzle-orm';
import {
  workspaces,
  workspaceMeta,
  users,
  userMeta,
  categories,
  accountCategories,
  transactions,
  recurringTemplates,
  recurringOccurrences,
  accounts,
  accountHistory,
  accountUpdateReminders,
  accountSnapshots,
  accountSnapshotItems,
  accountCashflows,
  accountRateSteps,
  accountScheduleOverrides,
  accountSchedules,
  scheduleReceipts,
  sinkingFunds,
  exchangeRates,
  sessions,
  passwordResetTokens,
  budgets,
  auditLogs,
  // Better Auth tables
  user,
  account,
  session as betterAuthSession,
  verification,
  passkey,
  twoFactor,
} from '@/db/schema';

import { seedWorkspace } from './domains/workspace';
import { seedUsers, type SeededUsers } from './domains/users';
import { seedPasskeys } from './domains/security';
import { seedCategories, seedAccountCategories } from './domains/categories';
import { seedBudgets } from './domains/budgets';
import { seedFireAnalytics } from './domains/fire';
import { seedSchedules } from './domains/schedule';
import { seedCardBillPayments } from './domains/cards';
import { seedInvestmentCashflows } from './domains/investments';
import {
  seedAccounts,
  seedAccountHistory,
  seedAccountUpdateReminders,
  seedAccountSnapshots,
} from './domains/accounts';
import {
  seedIncomeTransactions,
  seedExpenseTransactions,
  seedTransferTransactions,
  seedMemberTransactions,
  seedSecondaryCurrencyTransactions,
  backfillInitialBalance,
} from './domains/transactions';
import { seedRecurringData } from './domains/recurring';
import { seedTransactionAuditLogs } from './domains/audit';
import { seedStressData } from './domains/stress';
import { seedBulkTransactions, type BulkSeedOptions } from './bulk';

import { DEMO_ADMIN, DEMO_MEMBER, DEMO_SUPER_ADMIN, setSeederConfig } from './config';
import { getTrailingMonths } from './lib/dates';
import {
  configureSeedRun,
  DEFAULT_SEED,
  DEFAULT_SEED_MONTHS,
  isValidAnchor,
  MAX_SEED,
  seedRunSettings,
} from './lib/run';
import { isValidCurrency } from '@/lib/constants/currency';

// ============================================================================
// PRODUCTION GUARD
// ============================================================================

// `import.meta.env.MODE` is undefined under Bun, so use `process.env.NODE_ENV`,
// which `bun build` inlines at build time (NODE_ENV is set in build:scripts).
const isProduction = process.env.NODE_ENV === 'production';
const allowSeed = process.env.ALLOW_SEED === 'true';

if (isProduction && !allowSeed) {
  console.error('❌ Seeding disabled in production.');
  console.error('   Set ALLOW_SEED=true to override (use caution).');
  process.exit(1);
}

// ============================================================================
// ============================================================================

interface SeedOptions {
  withSuperAdmin: boolean;
  months: number;
  transactions: number;
  recurringTemplates: number;
  primaryCurrency: string;
  secondaryCurrency: string;
  anchor: string | undefined;
  seed: number;
  hideDecimals: string[];
  showHelp: boolean;
  isLegacyBenchmark: boolean;
  isLegacyStress: boolean;
}

function fail(message: string): never {
  console.error(`❌ ${message}`);
  process.exit(1);
}

const SWITCHES = new Set([
  '--yes',
  '--force',
  '--with-super-admin',
  '--benchmark',
  '--stress',
  '--help',
  '-h',
]);
const VALUE_OPTIONS = new Set([
  'months',
  'transactions',
  'anchor',
  'seed',
  'hide-decimals',
  'primary-currency',
  'secondary-currency',
]);

function parseArgs(): SeedOptions {
  const args = process.argv.slice(2);
  const wantsHelp = args.includes('--help') || args.includes('-h');
  for (const arg of wantsHelp ? [] : args) {
    const valueOption = /^--([a-z-]+)=/.exec(arg)?.[1];
    if (!SWITCHES.has(arg) && !(valueOption && VALUE_OPTIONS.has(valueOption))) {
      fail(`Unknown option ${arg}. Value options take the form --name=value; see --help.`);
    }
  }
  const flagValue = (name: string) =>
    args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const countFlag = (name: string, fallback: number) => {
    const raw = flagValue(name);
    if (raw === undefined) return fallback;
    if (!/^\d+$/.test(raw)) fail(`--${name} must be a whole number, got "${raw}"`);
    return Number(raw);
  };
  const currencyFlag = (name: string, fallback: string) => {
    const value = (flagValue(name) ?? fallback).toUpperCase();
    if (!/^[A-Z]{3}$/.test(value)) fail(`Invalid --${name}: ${value}. Use a 3-letter code.`);
    return value;
  };
  if (wantsHelp) {
    return {
      withSuperAdmin: false,
      months: DEFAULT_SEED_MONTHS,
      transactions: 0,
      recurringTemplates: 0,
      primaryCurrency: 'IDR',
      secondaryCurrency: 'USD',
      anchor: undefined,
      seed: DEFAULT_SEED,
      hideDecimals: [],
      showHelp: true,
      isLegacyBenchmark: false,
      isLegacyStress: false,
    };
  }

  const isLegacyBenchmark = args.includes('--benchmark');
  const isLegacyStress = args.includes('--stress');

  const anchor = flagValue('anchor');
  if (anchor !== undefined && !isValidAnchor(anchor)) {
    fail(`Invalid --anchor: ${anchor}. Use a real date as YYYY-MM-DD.`);
  }
  const hideDecimals = (flagValue('hide-decimals') ?? '')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  for (const code of hideDecimals) {
    if (!isValidCurrency(code)) fail(`Invalid --hide-decimals currency: ${code}`);
  }

  const seedFlag = () => {
    const seed = countFlag('seed', DEFAULT_SEED);
    if (seed > MAX_SEED) fail(`--seed must be at most ${MAX_SEED}, got ${flagValue('seed')}`);
    return seed;
  };

  let months = countFlag('months', DEFAULT_SEED_MONTHS);
  let transactions = countFlag('transactions', 0);
  if (isLegacyBenchmark) {
    months = 12;
    transactions = 10000;
  }
  if (isLegacyStress) {
    months = 60;
    transactions = 0;
  }

  return {
    withSuperAdmin: args.includes('--with-super-admin'),
    months,
    transactions,
    recurringTemplates: isLegacyBenchmark ? 20 : 0,
    primaryCurrency: currencyFlag('primary-currency', 'IDR'),
    secondaryCurrency: currencyFlag('secondary-currency', 'USD'),
    anchor,
    seed: seedFlag(),
    hideDecimals,
    showHelp: false,
    isLegacyBenchmark,
    isLegacyStress,
  };
}

function showHelp() {
  console.log(`
Database Seeder

Usage: bun run db:seed --yes [options]

The same --anchor and --seed always produce the same rows (except password hashes).

Options:
  --yes                    Confirm wiping the target database (required)
  --force                  Also wipe a database that holds non-demo users
  --with-super-admin       Seed superadmin@example.com with a random password, printed once
  --months=N               Seed transactions for this many months (default: ${DEFAULT_SEED_MONTHS})
  --anchor=YYYY-MM-DD      Date the data ends on (default: today in UTC)
  --seed=N                 Random seed for amounts, days and IDs (default: ${DEFAULT_SEED})
  --hide-decimals=CUR[,..] Turn on the hide decimals setting for these currencies (default: off)
  --transactions=N         Seed this many extra transactions (default: 0)
  --primary-currency=CUR   Set primary currency (default: IDR)
  --secondary-currency=CUR Set secondary currency (default: USD)
  --benchmark              Legacy: adds 10,000 transactions over 12 months
  --stress                 Legacy: generates 5 years of family data
  --help, -h               Show this help message

Examples:
  bun run db:seed --yes                                   # ${DEFAULT_SEED_MONTHS} months ending today
  bun run db:seed --yes --anchor=2026-12-15 --seed=7      # Reproducible data set
  bun run db:seed --yes --primary-currency=EUR --secondary-currency=GBP
  bun run db:seed --yes --months=3                        # 3 months of base data
  bun run db:seed --yes --transactions=5000               # Default months + 5000 extra transactions
  bun run db:seed --yes --benchmark                       # Legacy CI mode: 12 months + ~10k transactions
  bun run db:seed --yes --stress                          # 5 years of family history
`);
  process.exit(0);
}

// ============================================================================
// ============================================================================

async function clearAllTables() {
  console.log('⚠️  Clearing existing data...');

  try {
    // Disable FK checks during cleanup to avoid ordering issues
    db.run(sql`PRAGMA foreign_keys = OFF`);

    // Delete in reverse dependency order
    await db.delete(auditLogs);
    await db.delete(passwordResetTokens);
    await db.delete(sessions);
    await db.delete(scheduleReceipts);
    await db.delete(accountScheduleOverrides);
    await db.delete(accountRateSteps);
    await db.delete(accountSchedules);
    await db.delete(accountCashflows);
    await db.delete(sinkingFunds);
    await db.delete(exchangeRates);
    await db.delete(accountSnapshotItems);
    await db.delete(accountSnapshots);
    await db.delete(accountUpdateReminders);
    await db.delete(accountHistory);
    await db.delete(recurringOccurrences);
    await db.delete(recurringTemplates);
    await db.delete(transactions);
    await db.delete(budgets);
    await db.delete(accounts);
    await db.delete(accountCategories);
    await db.delete(categories);
    await db.delete(userMeta);
    // Better Auth tables (must be deleted before app users due to FK relationships)
    await db.delete(passkey);
    await db.delete(twoFactor);
    await db.delete(account);
    await db.delete(betterAuthSession);
    await db.delete(verification);
    await db.delete(user);
    await db.delete(users);
    await db.delete(workspaceMeta);
    await db.delete(workspaces);

    db.run(sql`PRAGMA foreign_keys = ON`);

    console.log('🧹 Vacuuming database...');
    db.run(sql`VACUUM`);

    console.log('✓ All tables cleared');
  } catch (error) {
    if (error instanceof Error && error.message.includes('no such table')) {
      console.error('❌ Database tables not found.');
      console.error("💡 Run 'bun run aw db migrate' to create tables.");
      process.exit(1);
    }
    throw error;
  }
}

// ============================================================================
// MAIN SEED FUNCTION
// ============================================================================

async function seed() {
  const options = parseArgs();

  if (options.showHelp) {
    showHelp();
  }

  enforceWipeGuard({
    dbPath: resolveDatabasePath(),
    action: 'wipe and reseed',
    ...parseWipeFlags(process.argv.slice(2)),
  });

  // Never a constant: a public default password would open /admin on any seeded deployment.
  const superAdminPassword = options.withSuperAdmin
    ? randomBytes(18).toString('base64url')
    : undefined;

  setSeederConfig({
    PRIMARY_CURRENCY: options.primaryCurrency,
    SECONDARY_CURRENCY: options.secondaryCurrency,
  });
  configureSeedRun({ anchor: options.anchor, seed: options.seed });
  const run = seedRunSettings();

  console.log('🌱 Starting database seed...\n');
  console.log(
    `   Configuration: ${options.months} months, ${options.transactions} extra transactions`
  );
  console.log(
    `   Currencies: ${options.primaryCurrency} (Primary), ${options.secondaryCurrency} (Secondary)`
  );
  console.log(`   Anchor: ${run.anchor}, seed: ${run.seed}`);
  if (options.isLegacyBenchmark) {
    console.log('   (Legacy --benchmark mode enabled)');
  }
  if (options.isLegacyStress) {
    console.log('   (Legacy --stress mode enabled)');
  }
  console.log();

  const startTime = Date.now();

  try {
    await clearAllTables();

    // Seed in dependency order
    const workspaceId = await seedWorkspace({ hideDecimals: options.hideDecimals });
    const { adminUserId, memberUserId }: SeededUsers = await seedUsers(workspaceId, {
      superAdminPassword,
    });
    await seedPasskeys(adminUserId, memberUserId);
    const categoryMap = await seedCategories(workspaceId, adminUserId);
    const accountCategoryMap = await seedAccountCategories(workspaceId, adminUserId);

    // If stress mode, we use 3 months for base data, then stress data handles the rest
    const baseMonths = options.isLegacyStress ? 3 : options.months;
    const monthsToSeed = getTrailingMonths(baseMonths);

    // Seed budgets for expense categories
    await seedBudgets(workspaceId, adminUserId, categoryMap, monthsToSeed);

    // Seed accounts FIRST (transactions now depend on accounts)
    const accountMap = await seedAccounts(
      workspaceId,
      adminUserId,
      memberUserId,
      accountCategoryMap,
      monthsToSeed
    );

    await seedIncomeTransactions(
      workspaceId,
      adminUserId,
      memberUserId,
      categoryMap,
      accountMap,
      monthsToSeed
    );
    await seedExpenseTransactions(workspaceId, adminUserId, categoryMap, accountMap, monthsToSeed);
    await seedTransferTransactions(workspaceId, adminUserId, accountMap, monthsToSeed);

    await seedMemberTransactions(workspaceId, memberUserId, categoryMap, accountMap, monthsToSeed);
    await seedSecondaryCurrencyTransactions(
      workspaceId,
      adminUserId,
      categoryMap,
      accountMap,
      monthsToSeed
    );

    await seedTransactionAuditLogs(workspaceId, adminUserId, memberUserId);

    // Seed recurring templates + occurrences
    await seedRecurringData(workspaceId, adminUserId, categoryMap, accountMap);

    await seedFireAnalytics(workspaceId, adminUserId, categoryMap);
    await seedSchedules(workspaceId, adminUserId, categoryMap, accountMap);

    // Bulk/benchmark transactions (if requested)
    if (options.transactions > 0 && !options.isLegacyStress) {
      const bulkOptions: BulkSeedOptions = {
        transactionCount: options.transactions,
        monthsCount: options.months,
        recurringTemplateCount: options.recurringTemplates,
      };
      await seedBulkTransactions(workspaceId, adminUserId, categoryMap, accountMap, bulkOptions);
    }

    // Stress mode: 5 years of realistic family activity
    if (options.isLegacyStress) {
      await seedStressData(
        workspaceId,
        adminUserId,
        memberUserId,
        categoryMap,
        accountMap,
        options.months
      );
    }

    console.log('💳 Seeding credit card bill payments...');
    const cardPayments = await seedCardBillPayments(workspaceId, adminUserId, accountMap);
    console.log(`✓ Created ${cardPayments} card bill payments`);
    console.log('📊 Seeding investment cashflows for cost basis and returns...');
    const cashflows = await seedInvestmentCashflows(
      workspaceId,
      adminUserId,
      accountMap,
      monthsToSeed
    );
    console.log(`✓ Created ${cashflows} investment cashflows`);

    await seedAccountHistory(accountMap, monthsToSeed.length, {
      followLedger: options.transactions === 0 && !options.isLegacyStress,
    });
    await seedAccountUpdateReminders(workspaceId, adminUserId, accountMap);
    await seedAccountSnapshots(workspaceId, adminUserId, accountMap, monthsToSeed);

    // Backfill initial_balance for any accounts that don't have it
    await backfillInitialBalance();

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log(`\n✅ Database seeded successfully in ${elapsed}s!`);
    console.log(`   📊 Base data: ${baseMonths} months of transactions`);
    if (options.transactions > 0) {
      console.log(`   📈 Bulk data: ~${options.transactions} extra transactions`);
    }
    if (options.isLegacyStress) {
      console.log(`   🔥 Stress data: ${options.months} months of family activity`);
    }

    console.log('\n📋 Demo Credentials:');
    console.log('\n   Dad User:');
    console.log(`   Email:    ${DEMO_ADMIN.email}`);
    console.log(`   Password: ${DEMO_ADMIN.password}`);
    console.log('\n   Mom User:');
    console.log(`   Email:    ${DEMO_MEMBER.email}`);
    console.log(`   Password: ${DEMO_MEMBER.password}`);
    if (options.isLegacyStress) {
      console.log('\n   Additional Family Members:');
      console.log('   Email:    teen@example.com');
      console.log('   Password: demo123456789');
      console.log('   Email:    youngest@example.com');
      console.log('   Password: demo123456789');
    }
    if (superAdminPassword) {
      console.log('\n   Super Admin User (password shown once, it is not stored anywhere else):');
      console.log(`   Email:    ${DEMO_SUPER_ADMIN.email}`);
      console.log(`   Password: ${superAdminPassword}`);
    }
  } catch (error) {
    console.error('\n❌ Seeding failed:', error);
    process.exit(1);
  }
}

seed();
