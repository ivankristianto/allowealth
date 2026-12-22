/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { db } from '@/db';
import { categories, accountCategories } from '@/db/schema';
import { DEFAULT_ACCOUNT_CATEGORIES } from '@/lib/constants';
import { DEFAULT_CATEGORY_COLOR } from '@/lib/category-colors';
import { DEFAULT_CATEGORY_INTENT } from '@/lib/enums';
import { seedId, seedNow } from '../lib/run';
import { CUSTOM_ACCOUNT_CATEGORIES } from '../data/accounts';
import { CATEGORY_STYLES, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../data/categories';

export async function seedCategories(
  workspaceId: string,
  userId: string
): Promise<Map<string, string>> {
  console.log('🏷️  Seeding categories...');

  const categoryMap = new Map<string, string>();
  const now = seedNow();

  for (const cat of INCOME_CATEGORIES) {
    const id = seedId();
    const style = CATEGORY_STYLES[cat.name] || {
      icon: 'circle-dot',
      color: DEFAULT_CATEGORY_COLOR,
    };
    await db.insert(categories).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: cat.name,
      type: 'income',
      income_source_type: cat.incomeSourceType ?? 'other',
      description: style.description || null,
      icon: style.icon,
      color: style.color,
      is_active: true,
      created_at: now,
      updated_at: now,
    });
    categoryMap.set(cat.name, id);
  }

  for (const cat of EXPENSE_CATEGORIES) {
    const id = seedId();
    const style = CATEGORY_STYLES[cat.name] || { icon: 'tag', color: DEFAULT_CATEGORY_COLOR };
    await db.insert(categories).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: cat.name,
      type: 'expense',
      intent: cat.intent ?? DEFAULT_CATEGORY_INTENT,
      description: style.description || null,
      icon: style.icon,
      color: style.color,
      is_active: true,
      created_at: now,
      updated_at: now,
    });
    categoryMap.set(cat.name, id);
  }

  console.log(`✓ Created ${categoryMap.size} categories`);
  return categoryMap;
}

/**
 * Seed default account categories (system categories)
 */
export async function seedAccountCategories(
  workspaceId: string,
  userId: string
): Promise<Map<string, string>> {
  console.log('🏷️  Seeding account categories...');

  const categoryMap = new Map<string, string>();
  const now = seedNow();

  for (const category of DEFAULT_ACCOUNT_CATEGORIES) {
    const id = seedId();
    await db.insert(accountCategories).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: category.name,
      description: category.description,
      is_liability: category.isLiability,
      is_system: true,
      sort_order: category.sortOrder,
      created_at: now,
      updated_at: now,
    });
    // First category per type wins, so 'other' stays 'Other', not 'Commodities & Precious Metals'.
    if (!categoryMap.has(category.legacyType)) categoryMap.set(category.legacyType, id);
  }

  const lastSortOrder = Math.max(
    ...DEFAULT_ACCOUNT_CATEGORIES.map((category) => category.sortOrder)
  );
  for (const [index, category] of CUSTOM_ACCOUNT_CATEGORIES.entries()) {
    const id = seedId();
    await db.insert(accountCategories).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: category.name,
      description: category.description,
      is_liability: category.isLiability,
      is_system: false,
      sort_order: lastSortOrder + index + 1,
      created_at: now,
      updated_at: now,
    });
    categoryMap.set(category.name, id);
  }

  console.log(`✓ Created ${categoryMap.size} account categories`);
  return categoryMap;
}
