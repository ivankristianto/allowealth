/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

/**
 * Investment schedule seeder: coupon terms for the demo bonds and deposits, one hand edit,
 * one rate change, and receipt links for the coupon income already seeded.
 */

import { and, eq, inArray } from 'drizzle-orm';
import { seedId, seedNow, anchorIso } from '../lib/run';
import { db } from '@/db';
import {
  accountRateSteps,
  accountScheduleOverrides,
  accountSchedules,
  scheduleReceipts,
  transactions,
} from '@/db/schema';
import { addMonths } from '@/lib/finance/months';

type ScheduleInsert = typeof accountSchedules.$inferInsert;
type Terms = Omit<ScheduleInsert, 'account_id' | 'workspace_id' | 'created_by_user_id'>;

export async function seedSchedules(
  workspaceId: string,
  userId: string,
  categoryMap: Map<string, string>,
  accountMap: Map<string, string>
): Promise<void> {
  console.log('🗓️  Seeding investment schedules...');

  const currentMonth = anchorIso().slice(0, 7);
  const now = seedNow();
  const stamps = { created_at: now, updated_at: now };
  const day = (monthOffset: number, dayOfMonth: string) =>
    `${addMonths(currentMonth, monthOffset)}-${dayOfMonth}`;

  const holdings: Array<{ account: string; receiptCategory?: string; terms: Terms }> = [
    {
      account: 'SBR012 Bond',
      receiptCategory: 'Bonds',
      terms: {
        instrument_group: 'government_bond',
        principal: '78000000',
        coupon_rate_pct: '6.15',
        frequency: 'monthly',
        first_payment_date: day(-11, '10'),
        purchase_date: day(-12, '15'),
        maturity_date: day(14, '10'),
      },
    },
    {
      account: 'ORI023 Bond',
      terms: {
        instrument_group: 'government_bond',
        principal: '20000000',
        coupon_rate_pct: '5.9',
        frequency: 'semiannual',
        first_payment_date: day(-4, '15'),
        purchase_date: day(-10, '15'),
        maturity_date: day(26, '15'),
      },
    },
    {
      account: 'SR018 Sukuk',
      terms: {
        instrument_group: 'corporate_bond',
        principal: '15000000',
        coupon_rate_pct: '8.4',
        frequency: 'quarterly',
        first_payment_date: day(-5, '20'),
        purchase_date: day(-8, '20'),
        maturity_date: day(7, '20'),
      },
    },
    {
      account: 'Mandiri Deposit - 1122',
      receiptCategory: 'Fixed Deposits',
      terms: {
        instrument_group: 'time_deposit',
        principal: '50000000',
        coupon_rate_pct: '4.25',
        frequency: 'monthly',
        first_payment_date: day(-5, '11'),
        purchase_date: day(-6, '11'),
        maturity_date: day(6, '11'),
      },
    },
    {
      account: 'BCA Deposit - 9912',
      terms: {
        instrument_group: 'time_deposit',
        principal: '120000000',
        coupon_rate_pct: '4.4',
        frequency: 'at_maturity',
        purchase_date: day(-2, '03'),
        maturity_date: day(4, '03'),
      },
    },
  ];

  const seeded = holdings.flatMap((holding) => {
    const accountId = accountMap.get(holding.account);
    return accountId ? [{ ...holding, accountId }] : [];
  });
  if (seeded.length === 0) return;

  await db.insert(accountSchedules).values(
    seeded.map((holding) => ({
      account_id: holding.accountId,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      ...holding.terms,
      ...stamps,
    }))
  );

  const floating = seeded.find((holding) => holding.account === 'SBR012 Bond');
  if (floating) {
    await db.insert(accountRateSteps).values({
      id: seedId(),
      workspace_id: workspaceId,
      account_id: floating.accountId,
      effective_from: day(3, '01'),
      rate_pct: '6.4',
      ...stamps,
    });
  }
  const sukuk = seeded.find((holding) => holding.account === 'SR018 Sukuk');
  if (sukuk) {
    await db.insert(accountScheduleOverrides).values({
      id: seedId(),
      workspace_id: workspaceId,
      account_id: sukuk.accountId,
      created_by_user_id: userId,
      month: addMonths(currentMonth, 7),
      amount: '350000',
      note: 'Final coupon covers a longer period',
      ...stamps,
    });
  }

  let linked = 0;
  for (const holding of seeded) {
    const categoryId = holding.receiptCategory && categoryMap.get(holding.receiptCategory);
    if (!categoryId) continue;
    const receipts = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'income'),
          inArray(transactions.category_id, [categoryId])
        )
      );
    if (receipts.length === 0) continue;
    await db.insert(scheduleReceipts).values(
      receipts.map((receipt) => ({
        transaction_id: receipt.id,
        account_id: holding.accountId,
        workspace_id: workspaceId,
        created_by_user_id: userId,
        created_at: now,
      }))
    );
    linked += receipts.length;
  }

  console.log(`✓ Created ${seeded.length} schedules and linked ${linked} receipts`);
}
