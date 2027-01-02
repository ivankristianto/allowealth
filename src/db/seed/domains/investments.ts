import { db } from '@/db';
import { accountCashflows } from '@/db/schema';
import { SEEDER_CONFIG } from '../config';
import { amt } from '../lib/amounts';
import { specificDate, type SeedMonth } from '../lib/dates';
import { seedId, seedRandom } from '../lib/run';

const CONTRIBUTION_PLANS = [
  { account: 'Dividend Portfolio', monthly: 1_250_000, day: 26 },
  { account: 'Schroder Dana Prestasi', monthly: 500_000, day: 27 },
];
const WITHDRAWAL = {
  account: 'Schroder Dana Prestasi',
  amount: 3_000_000,
  monthsAgo: 4,
  day: 12,
  notes: 'Redeemed part for school fees',
};
const VALUATION_EVERY_MONTHS = 3;
const VALUATION_ACCOUNT = 'Dividend Portfolio';
const VALUATION_START = 54_000_000;
const VALUATION_STEP = 1_400_000;

export async function seedInvestmentCashflows(
  workspaceId: string,
  userId: string,
  accountMap: Map<string, string>,
  monthsToSeed: SeedMonth[]
): Promise<number> {
  const currency = SEEDER_CONFIG.PRIMARY_CURRENCY;
  const rows: Array<typeof accountCashflows.$inferInsert> = [];
  const flow = (
    account: string,
    type: 'contribution' | 'withdrawal' | 'valuation',
    amount: number,
    date: Date,
    notes: string | null = null
  ) => {
    const accountId = accountMap.get(account);
    if (!accountId) return;
    rows.push({
      id: seedId(),
      workspace_id: workspaceId,
      account_id: accountId,
      created_by_user_id: userId,
      type,
      amount: amt(amount, currency),
      currency,
      flow_date: date.toISOString().slice(0, 10),
      notes,
      created_at: date,
      updated_at: date,
    });
  };

  for (const [monthIndex, { year, month }] of monthsToSeed.entries()) {
    const monthsAgo = monthsToSeed.length - 1 - monthIndex;
    for (const plan of CONTRIBUTION_PLANS) {
      const date = specificDate(year, month, plan.day);
      if (date) flow(plan.account, 'contribution', plan.monthly, date, 'Monthly top-up');
    }
    const valuationDate = specificDate(year, month, 28);
    if (monthsAgo > 0 && monthsAgo % VALUATION_EVERY_MONTHS === 0 && valuationDate) {
      const value = VALUATION_START + VALUATION_STEP * monthIndex * (0.9 + seedRandom() * 0.2);
      flow(VALUATION_ACCOUNT, 'valuation', value, valuationDate, 'Broker statement');
    }
    const withdrawalDate = specificDate(year, month, WITHDRAWAL.day);
    if (monthsAgo === WITHDRAWAL.monthsAgo && withdrawalDate) {
      flow(WITHDRAWAL.account, 'withdrawal', WITHDRAWAL.amount, withdrawalDate, WITHDRAWAL.notes);
    }
  }

  if (rows.length > 0) await db.insert(accountCashflows).values(rows);
  return rows.length;
}
