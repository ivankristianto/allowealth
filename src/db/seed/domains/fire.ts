/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

/**
 * FIRE Analytics Seeder: monthly FX rates, FIRE settings and sinking funds
 */

import { nanoid } from 'nanoid';
import { db } from '@/db';
import { exchangeRates, sinkingFunds, workspaceMeta } from '@/db/schema';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import { FIRE_SETTINGS_DEFAULTS, type FireSettings } from '@/lib/contracts/fire-analytics';
import { addMonths } from '@/lib/finance/months';
import { SEEDER_CONFIG } from '../config';

const RATE_MONTHS = 12;
// Demo rates only exist for this pair; other currency setups start with an empty rate table
const DEMO_PAIR = { base: 'USD', quote: 'IDR' };
const DEMO_RATES = [
  15890, 15950, 16120, 16240, 16310, 16180, 16090, 16220, 16370, 16450, 16390, 16480,
];

export async function seedFireAnalytics(
  workspaceId: string,
  userId: string,
  categoryMap: Map<string, string>
): Promise<void> {
  console.log('🔥 Seeding FX rates, FIRE settings and sinking funds...');

  const currentMonth = new Date().toISOString().slice(0, 7);
  const hasDemoPair =
    SEEDER_CONFIG.SECONDARY_CURRENCY === DEMO_PAIR.base &&
    SEEDER_CONFIG.PRIMARY_CURRENCY === DEMO_PAIR.quote;

  if (hasDemoPair) {
    await db.insert(exchangeRates).values(
      DEMO_RATES.map((rate, index) => ({
        id: nanoid(),
        workspace_id: workspaceId,
        created_by_user_id: userId,
        base_currency: DEMO_PAIR.base,
        quote_currency: DEMO_PAIR.quote,
        month: addMonths(currentMonth, index - (RATE_MONTHS - 1)),
        rate: String(rate),
      }))
    );
  }

  const settings: FireSettings = {
    ...FIRE_SETTINGS_DEFAULTS,
    birth_year: new Date().getUTCFullYear() - 38,
    target_fire_age: 50,
    default_fx_rate: hasDemoPair ? '16000' : null,
    classification_reviewed: [],
  };
  await db.insert(workspaceMeta).values({
    id: nanoid(),
    workspace_id: workspaceId,
    meta_key: WORKSPACE_META_KEYS.FIRE_SETTINGS,
    meta_value: JSON.stringify(settings),
  });

  const funds = [
    { name: 'Family Holiday', category: 'Holiday', target: '24000000', monthly: '2000000' },
    { name: 'School Fees', category: 'Kids Expenses', target: '18000000', monthly: '1500000' },
  ];
  await db.insert(sinkingFunds).values(
    funds.map((fund) => ({
      id: nanoid(),
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: fund.name,
      target_amount: fund.target,
      monthly_allocation: fund.monthly,
      currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
      linked_category_id: categoryMap.get(fund.category) ?? null,
      start_month: addMonths(currentMonth, -5),
    }))
  );

  console.log(
    `✓ Created ${hasDemoPair ? RATE_MONTHS : 0} FX rates and ${funds.length} sinking funds`
  );
}
