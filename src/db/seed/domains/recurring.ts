import { SEEDER_CONFIG } from '../config';
/* eslint-disable no-console -- Console output is intentional for seeder progress feedback */

import { db } from '@/db';
import { recurringTemplates, recurringOccurrences, transactions } from '@/db/schema';
import {
  calculateDueDate,
  shouldGenerateOccurrence,
  generateInstallmentDescription,
} from '@/lib/utils/recurring-dates';
import { seedId, seedNow } from '../lib/run';
import { eq } from 'drizzle-orm';
import { anchorMonthDay, SEED_TIME_HOUR } from '../lib/dates';
import { anchorIso } from '../lib/run';
import { getISODateParts } from '@/lib/utils/date';
import { amt } from '../lib/amounts';
import { RECURRING_TEMPLATE_DATA } from '../data/recurring';

/**
 * Seed recurring templates and occurrences with mixed statuses.
 */
export async function seedRecurringData(
  workspaceId: string,
  userId: string,
  categoryMap: Map<string, string>,
  accountMap: Map<string, string>
): Promise<{
  templateCount: number;
  occurrenceCount: number;
  confirmedCount: number;
  skippedCount: number;
}> {
  console.log('🔁 Seeding recurring templates and occurrences...');

  const now = seedNow();
  const todayIso = anchorIso();
  const { year: todayYear, month: todayMonth } = getISODateParts(todayIso);
  const windowStartIso = new Date(Date.UTC(todayYear, todayMonth - 3, 1))
    .toISOString()
    .slice(0, 10);
  const windowEndIso = new Date(Date.UTC(todayYear, todayMonth + 2, 0)).toISOString().slice(0, 10);

  let templateCount = 0;
  let occurrenceCount = 0;
  let confirmedCount = 0;
  let skippedCount = 0;

  for (const seedTemplate of RECURRING_TEMPLATE_DATA) {
    const categoryId = categoryMap.get(seedTemplate.category);
    const accountId = accountMap.get(seedTemplate.account);

    if (!categoryId || !accountId) {
      console.warn(
        `Skipping recurring template "${seedTemplate.name}" due to missing category/account mapping.`
      );
      continue;
    }

    const templateId = seedId();
    const templateStatus = seedTemplate.status || 'active';
    const startingOccurrence = seedTemplate.startingOccurrenceNumber || 1;
    const startDate = anchorMonthDay(seedTemplate.start.months, seedTemplate.start.day);
    const endDate = seedTemplate.end
      ? anchorMonthDay(seedTemplate.end.months, seedTemplate.end.day)
      : null;
    const lastDueDate = templateStatus === 'cancelled' ? anchorMonthDay(-1, 1) : windowEndIso;

    const { pausedSince } = seedTemplate;
    const pausedAt =
      pausedSince &&
      new Date(`${anchorMonthDay(pausedSince.months, pausedSince.day)}T12:00:00.000Z`);

    await db.insert(recurringTemplates).values({
      id: templateId,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: seedTemplate.name,
      type: seedTemplate.type,
      amount: amt(Number(seedTemplate.amount), SEEDER_CONFIG.PRIMARY_CURRENCY),
      currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
      category_id: categoryId,
      account_id: accountId,
      day_of_month: seedTemplate.dayOfMonth,
      start_date: startDate,
      end_date: endDate,
      total_occurrences: seedTemplate.totalOccurrences || null,
      is_installment: seedTemplate.isInstallment || false,
      installment_label: seedTemplate.installmentLabel || null,
      starting_occurrence_number: startingOccurrence,
      frequency: seedTemplate.frequency || 'monthly',
      interval_count: seedTemplate.intervalCount || 1,
      description: seedTemplate.description || null,
      status: templateStatus,
      created_at: now,
      updated_at: pausedAt ?? now,
    });

    templateCount++;

    const generatedOccurrences: Array<{ id: string; dueDate: string; occurrenceNumber: number }> =
      [];

    for (let offset = 0; offset < 72; offset++) {
      const occurrenceNumber = startingOccurrence + offset;
      const dueDate = calculateDueDate(
        startDate,
        seedTemplate.dayOfMonth,
        offset,
        seedTemplate.frequency || 'monthly',
        seedTemplate.intervalCount || 1
      );

      if (dueDate < windowStartIso) {
        continue;
      }

      if (dueDate > lastDueDate) {
        break;
      }

      if (
        !shouldGenerateOccurrence(
          {
            total_occurrences: seedTemplate.totalOccurrences || null,
            end_date: endDate,
          },
          occurrenceNumber,
          dueDate
        )
      ) {
        break;
      }

      const occurrenceId = seedId();
      const dueAt = new Date(`${dueDate}T${String(SEED_TIME_HOUR).padStart(2, '0')}:00:00.000Z`);

      await db.insert(recurringOccurrences).values({
        id: occurrenceId,
        template_id: templateId,
        workspace_id: workspaceId,
        due_date: dueDate,
        occurrence_number: occurrenceNumber,
        status: 'pending',
        transaction_id: null,
        confirmed_amount: null,
        skip_reason: null,
        confirmed_at: null,
        created_at: dueAt,
        updated_at: dueAt,
      });

      generatedOccurrences.push({ id: occurrenceId, dueDate, occurrenceNumber });
      occurrenceCount++;
    }

    if (templateStatus !== 'active' && templateStatus !== 'cancelled') {
      continue;
    }

    const pastOccurrences = generatedOccurrences
      .filter((occurrence) => occurrence.dueDate < todayIso)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const confirmOccurrence = async (occurrence: (typeof generatedOccurrences)[number]) => {
      const transactionId = seedId();
      const transactionDate = new Date(`${occurrence.dueDate}T00:00:00.000Z`);
      const description =
        seedTemplate.isInstallment && seedTemplate.totalOccurrences
          ? generateInstallmentDescription(
              seedTemplate.name,
              seedTemplate.installmentLabel || 'Installment',
              occurrence.occurrenceNumber,
              seedTemplate.totalOccurrences
            )
          : seedTemplate.description || seedTemplate.name;

      await db.insert(transactions).values({
        id: transactionId,
        workspace_id: workspaceId,
        created_by_user_id: userId,
        category_id: categoryId,
        account_id: accountId,
        type: seedTemplate.type,
        amount: amt(Number(seedTemplate.amount), SEEDER_CONFIG.PRIMARY_CURRENCY),
        currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
        description,
        transaction_date: transactionDate,
        created_at: transactionDate,
        updated_at: transactionDate,
      });

      await db
        .update(recurringOccurrences)
        .set({
          status: 'confirmed',
          transaction_id: transactionId,
          confirmed_amount: amt(Number(seedTemplate.amount), SEEDER_CONFIG.PRIMARY_CURRENCY),
          confirmed_at: transactionDate,
          updated_at: transactionDate,
        })
        .where(eq(recurringOccurrences.id, occurrence.id));

      confirmedCount++;
    };

    if (templateStatus === 'cancelled') {
      for (const occurrence of pastOccurrences) await confirmOccurrence(occurrence);
      continue;
    }

    const firstPast = pastOccurrences[0];
    if (firstPast) await confirmOccurrence(firstPast);

    const secondPast = pastOccurrences[1];
    if (secondPast && !seedTemplate.leavePastUnpaid) {
      await db
        .update(recurringOccurrences)
        .set({
          status: 'skipped',
          skip_reason: 'Seeded example: skipped this month',
          updated_at: now,
        })
        .where(eq(recurringOccurrences.id, secondPast.id));

      skippedCount++;
    }
  }

  console.log(
    `✓ Created ${templateCount} recurring templates, ${occurrenceCount} occurrences (${confirmedCount} confirmed, ${skippedCount} skipped)`
  );

  return { templateCount, occurrenceCount, confirmedCount, skippedCount };
}
