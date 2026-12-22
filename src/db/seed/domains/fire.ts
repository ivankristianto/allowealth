/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { seedId, seedNow, anchorIso } from '../lib/run';
import { db } from '@/db';
import { exchangeRates, sinkingFunds, workspaceMeta } from '@/db/schema';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import { FIRE_SETTINGS_DEFAULTS, type FireSettings } from '@/lib/contracts/fire-analytics';
import { addMonths } from '@/lib/finance/months';
import { SEEDER_CONFIG } from '../config';
import { DEMO_PAIR, DEMO_RATES, hasDemoPair } from '../data/exchange-rates';

const RATE_MONTHS = DEMO_RATES.length;

export async function seedFireAnalytics(
  workspaceId: string,
  userId: string,
  categoryMap: Map<string, string>
): Promise<void> {
  console.log('🔥 Seeding FX rates, FIRE settings and sinking funds...');

  const currentMonth = anchorIso().slice(0, 7);
  const withDemoRates = hasDemoPair();
  const now = seedNow();

  if (withDemoRates) {
    await db.insert(exchangeRates).values(
      DEMO_RATES.map((rate, index) => ({
        id: seedId(),
        workspace_id: workspaceId,
        created_by_user_id: userId,
        base_currency: DEMO_PAIR.base,
        quote_currency: DEMO_PAIR.quote,
        month: addMonths(currentMonth, index - (RATE_MONTHS - 1)),
        rate: String(rate),
        created_at: now,
        updated_at: now,
      }))
    );
  }

  const settings: FireSettings = {
    ...FIRE_SETTINGS_DEFAULTS,
    birth_year: now.getUTCFullYear() - 38,
    target_fire_age: 50,
    default_fx_rate: withDemoRates ? '16000' : null,
    classification_reviewed: [],
  };
  await db.insert(workspaceMeta).values({
    id: seedId(),
    workspace_id: workspaceId,
    meta_key: WORKSPACE_META_KEYS.FIRE_SETTINGS,
    meta_value: JSON.stringify(settings),
    created_at: now,
    updated_at: now,
  });

  const funds = [
    { name: 'Family Holiday', category: 'Holiday', target: '24000000', monthly: '2000000' },
    { name: 'School Fees', category: 'Kids Expenses', target: '18000000', monthly: '1500000' },
  ];
  await db.insert(sinkingFunds).values(
    funds.map((fund) => ({
      id: seedId(),
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: fund.name,
      target_amount: fund.target,
      monthly_allocation: fund.monthly,
      currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
      linked_category_id: categoryMap.get(fund.category) ?? null,
      start_month: addMonths(currentMonth, -5),
      created_at: now,
      updated_at: now,
    }))
  );

  console.log(
    `✓ Created ${withDemoRates ? RATE_MONTHS : 0} FX rates and ${funds.length} sinking funds`
  );
}
