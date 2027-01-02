import { and, eq, inArray } from 'drizzle-orm';
import { type IDatabase, getActiveSchema } from '@/db';
import { CacheKeys, CacheTags, hashFilters } from '@/lib/cache';
import { cacheOrFetch } from '@/lib/cache/cache-or-fetch';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import type {
  ForecastFilters,
  ForecastResult,
  ForecastRow,
  ForecastCurrencyTotals,
  RecurringTemplate,
  RecurringTemplateOutput,
} from '@/lib/types/recurring';
import type { PaymentPlan } from '@/lib/recurring/next-payment';
import type { Currency } from '@/lib/enums';
import { decimalAdd, decimalRound, decimalSubtract } from '@/lib/utils/decimal';
import { calculateDueDate, shouldGenerateOccurrence } from '@/lib/utils/recurring-dates';
import { formatRecurringRhythm } from '@/lib/utils/recurring-frequency';
import { normalizeForecastFilters } from '@/lib/utils/recurring-forecast-filters';
import { getCurrentDateISO, getDatePartsInTimeZone } from '@/lib/utils/date';
import { RecurringTemplateService } from './recurring-template.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import {
  mapRecurringTemplateOutput,
  type RecurringTemplateWithRelations,
} from './recurring-template-output';

export function computeForecast(
  templates: RecurringTemplateOutput[],
  startYear: number,
  startMonth: number,
  monthCount: number
): ForecastResult {
  const monthKeys: string[] = [];
  for (let i = 0; i < monthCount; i++) {
    const d = new Date(Date.UTC(startYear, startMonth - 1 + i, 1));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    monthKeys.push(`${y}-${m}`);
  }

  const windowStart = `${monthKeys[0]}-01`;
  const lastKey = monthKeys[monthKeys.length - 1];
  const [lastY, lastM] = lastKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(lastY, lastM, 0)).getUTCDate();
  const windowEnd = `${lastKey}-${String(lastDay).padStart(2, '0')}`;

  const currencyTotalsMap = new Map<
    Currency,
    Record<string, { income: string; expense: string }>
  >();

  const rows: ForecastRow[] = templates.map((tpl) => {
    const frequency = tpl.frequency ?? 'monthly';
    const intervalCount = tpl.interval_count ?? 1;
    const frequencyLabel = formatRecurringRhythm({
      frequency,
      intervalCount,
      dayOfMonth: tpl.day_of_month,
      paymentDate: tpl.start_date,
    });

    const months: Record<string, string | null> = {};
    for (const mk of monthKeys) {
      months[mk] = null;
    }

    // Calculate starting offset to skip pre-window occurrences
    const startDate = new Date(tpl.start_date + 'T00:00:00Z');
    const windowStartDate = new Date(Date.UTC(startYear, startMonth - 1, 1));
    let startOffset = 0;
    if (frequency === 'weekly') {
      const msGap = windowStartDate.getTime() - startDate.getTime();
      const weeksGap = Math.floor(msGap / (intervalCount * 7 * 86400000));
      startOffset = Math.max(0, weeksGap - 2);
    } else {
      const monthsGap =
        (startYear - startDate.getUTCFullYear()) * 12 + (startMonth - 1 - startDate.getUTCMonth());
      startOffset = Math.max(0, Math.floor(monthsGap / intervalCount) - 2);
    }
    const maxIterations =
      startOffset + (frequency === 'weekly' ? (monthCount + 1) * 6 : (monthCount + 1) * 2);

    for (let offset = startOffset; offset < maxIterations; offset++) {
      const dueDate = calculateDueDate(
        tpl.start_date,
        tpl.day_of_month,
        offset,
        frequency,
        intervalCount
      );

      if (dueDate > windowEnd) break;
      if (dueDate < windowStart) continue;

      const occurrenceNumber = tpl.starting_occurrence_number + offset;
      if (
        !shouldGenerateOccurrence(
          { total_occurrences: tpl.total_occurrences, end_date: tpl.end_date },
          occurrenceNumber,
          dueDate
        )
      ) {
        continue;
      }

      const mk = dueDate.slice(0, 7);
      if (months[mk] !== undefined) {
        const previousAmount = months[mk] ?? '0';
        months[mk] = decimalRound(decimalAdd(previousAmount, tpl.amount));
      }
    }

    // Accumulate totals only for active templates
    if (tpl.status === 'active') {
      if (!currencyTotalsMap.has(tpl.currency)) {
        const init: Record<string, { income: string; expense: string }> = {};
        for (const mk of monthKeys) {
          init[mk] = { income: '0', expense: '0' };
        }
        currencyTotalsMap.set(tpl.currency, init);
      }
      const totals = currencyTotalsMap.get(tpl.currency)!;
      for (const mk of monthKeys) {
        if (months[mk]) {
          if (tpl.type === 'income') {
            totals[mk].income = decimalAdd(totals[mk].income, months[mk]!);
          } else {
            totals[mk].expense = decimalAdd(totals[mk].expense, months[mk]!);
          }
        }
      }
    }

    return {
      templateId: tpl.id,
      templateName: tpl.name,
      templateType: tpl.type,
      frequencyLabel,
      currency: tpl.currency,
      status: tpl.status,
      category: {
        id: tpl.category.id,
        name: tpl.category.name,
        icon: tpl.category.icon,
        color: tpl.category.color,
      },
      account: {
        id: tpl.account.id,
        name: tpl.account.name,
      },
      months,
    };
  });

  const totals: ForecastCurrencyTotals[] = Array.from(currencyTotalsMap.entries()).map(
    ([currency, monthMap]) => {
      const months: Record<string, { income: string; expense: string; net: string }> = {};
      for (const mk of monthKeys) {
        const { income, expense } = monthMap[mk];
        months[mk] = {
          income: decimalRound(income),
          expense: decimalRound(expense),
          net: decimalRound(decimalSubtract(income, expense)),
        };
      }
      return { currency, months };
    }
  );

  return { rows, totals, monthKeys };
}

const FORECAST_TTL = 6 * 60 * 60;

export class RecurringForecastService {
  private schema = getActiveSchema();
  private db: IDatabase;
  private workspaceMetaService: WorkspaceMetaService;

  constructor(db: IDatabase) {
    this.db = db;
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  async getForecast(
    workspaceId: string,
    filters: ForecastFilters = {},
    monthCount: number = 12,
    perf?: PerfCollector
  ): Promise<ForecastResult> {
    const normalizedFilters = normalizeForecastFilters(filters);
    const timeZone = await this.workspaceMetaService.getTimezone(workspaceId);
    const { year: startYear, month: startMonth } = getDatePartsInTimeZone(timeZone);
    // The start month is in the key so a cached forecast rolls over with the workspace's month
    const filterKey = hashFilters({
      ...normalizedFilters,
      monthCount,
      startYear,
      startMonth,
      ...(normalizedFilters.status === 'active' ? {} : { today: getCurrentDateISO(timeZone) }),
    } as Record<string, unknown>);
    const cacheKey = CacheKeys.recurringForecast(workspaceId, filterKey);

    return cacheOrFetch(
      cacheKey,
      { ttl: FORECAST_TTL, tags: [CacheTags.workspace(workspaceId)] },
      async () => {
        const conditions = [eq(this.schema.recurringTemplates.workspace_id, workspaceId)];

        if (normalizedFilters.status === 'all') {
          conditions.push(inArray(this.schema.recurringTemplates.status, ['active', 'paused']));
        } else {
          conditions.push(eq(this.schema.recurringTemplates.status, normalizedFilters.status));
        }

        if (normalizedFilters.type) {
          conditions.push(eq(this.schema.recurringTemplates.type, normalizedFilters.type));
        }

        if (normalizedFilters.accountIds && normalizedFilters.accountIds.length > 0) {
          conditions.push(
            inArray(this.schema.recurringTemplates.account_id, normalizedFilters.accountIds)
          );
        }

        const templates = await trackQuery('forecast.findTemplates', perf, async () => {
          return this.db.query.recurringTemplates.findMany({
            where: and(...conditions),
            with: {
              category: true,
              account: true,
            },
          });
        });

        const paused = templates.filter(({ status }) => status === 'paused');
        const resumedPlans =
          paused.length > 0
            ? await new RecurringTemplateService(this.db).getPaymentPlans(
                workspaceId,
                paused as RecurringTemplate[]
              )
            : new Map<string, PaymentPlan>();
        const mapped: RecurringTemplateOutput[] = templates.map((template) => {
          const { start_date } = resumedPlans.get(template.id)?.schedule ?? template;
          return mapRecurringTemplateOutput(
            { ...template, start_date } as RecurringTemplateWithRelations,
            { pendingCount: 0, confirmedCount: 0, skippedCount: 0, nextDueDate: null }
          );
        });

        return computeForecast(mapped, startYear, startMonth, monthCount);
      },
      perf
    );
  }
}
