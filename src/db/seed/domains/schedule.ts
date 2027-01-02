/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

/**
 * Investment schedule seeder: coupon terms for the demo bonds and deposits, one hand edit,
 * one rate change, and receipt links for the coupon income already seeded.
 */

import { and, asc, eq, gte, inArray } from 'drizzle-orm';
import { seedId, seedNow, anchorIso } from '../lib/run';
import { db } from '@/db';
import {
  accountRateSteps,
  accountScheduleOverrides,
  accountSchedules,
  scheduleReceipts,
  transactions,
} from '@/db/schema';
import { addMonths, shiftDate } from '@/lib/finance/months';
import { addDaysISO } from '@/lib/utils/date';
import { CURRENT_ACCOUNT_NAME } from '../data/accounts';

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

  const maturesSoon = addDaysISO(anchorIso(), 9);
  const matured = addDaysISO(anchorIso(), -4);

  const holdings: Array<{
    account: string;
    receiptCategory?: string;
    payoutAccount?: string;
    terms: Terms;
  }> = [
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
        purchase_price: '18900000',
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
        purchase_price: '15450000',
      },
    },
    {
      account: 'Mandiri Deposit - 1122',
      receiptCategory: 'Fixed Deposits',
      payoutAccount: CURRENT_ACCOUNT_NAME,
      terms: {
        instrument_group: 'time_deposit',
        principal: '50000000',
        coupon_rate_pct: '4.25',
        frequency: 'monthly',
        first_payment_date: day(-8, '11'),
        purchase_date: day(-9, '11'),
        maturity_date: day(3, '11'),
      },
    },
    {
      account: 'BCA Deposit - 9912',
      payoutAccount: 'CIMB - 4410',
      terms: {
        instrument_group: 'time_deposit',
        principal: '120000000',
        coupon_rate_pct: '4.4',
        frequency: 'at_maturity',
        purchase_date: shiftDate(maturesSoon, -3),
        maturity_date: maturesSoon,
      },
    },
    {
      account: 'BNI Deposit - 3307',
      payoutAccount: CURRENT_ACCOUNT_NAME,
      terms: {
        instrument_group: 'time_deposit',
        principal: '25000000',
        coupon_rate_pct: '3.75',
        frequency: 'at_maturity',
        purchase_date: shiftDate(matured, -1),
        maturity_date: matured,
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
      payout_account_id: holding.payoutAccount ? accountMap.get(holding.payoutAccount) : null,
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
    const incomes = await db
      .select({ id: transactions.id, date: transactions.transaction_date })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'income'),
          inArray(transactions.category_id, [categoryId]),
          gte(
            transactions.transaction_date,
            new Date(`${addDaysISO(holding.terms.purchase_date, 1)}T00:00:00.000Z`)
          )
        )
      )
      .orderBy(asc(transactions.transaction_date), asc(transactions.id));
    const receiptByMonth = new Map<string, string>();
    for (const income of incomes) {
      const month = income.date.toISOString().slice(0, 7);
      if (!receiptByMonth.has(month)) receiptByMonth.set(month, income.id);
    }
    const receipts = [...receiptByMonth.values()].map((id) => ({ id }));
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
