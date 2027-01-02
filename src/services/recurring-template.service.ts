import { and, asc, desc, eq, gt, inArray, like, ne, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type DbTransaction, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import type { recurringOccurrences } from '@/db/schema';
import { logAuditEvent } from '@/lib/audit-log';
import { CacheKeys, CacheTags, hashFilters, invalidateTags } from '@/lib/cache';
import { cacheOrFetch } from '@/lib/cache/cache-or-fetch';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import { getCurrentDateISO } from '@/lib/utils/date';
import { assertCategoriesAllowed } from '@/lib/token-write-limits';
import { parse } from 'valibot';
import type {
  RecurringTemplate,
  RecurringTemplateOutput,
  ResumedRecurringTemplateOutput,
} from '@/lib/types/recurring';
import {
  createRecurringTemplateSchema,
  updateRecurringTemplateSchema,
  type CreateRecurringTemplateInput,
  type UpdateRecurringTemplateInput,
} from '@/lib/validation/recurring';
import { shouldGenerateOccurrence } from '@/lib/utils/recurring-dates';
import { occurrenceLookaheadEnd } from '@/lib/recurring/lookahead';
import {
  dueDateOfNumber,
  editedPayments,
  editedSchedule,
  nextNumber,
  numberRefusal,
  openUpcomingNumber,
  paymentOutlook,
  planAfterPause,
  type PaymentHistory,
  type PaymentPlan,
  type PaymentSchedule,
  type SavedPlan,
} from '@/lib/recurring/next-payment';
import { RecurringServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';
import {
  mapRecurringTemplateOutput,
  type RecurringOccurrenceStats,
  type RecurringTemplateWithRelations,
} from './recurring-template-output';

// 8 columns per row keeps a chunk well under SQLite's bound-parameter limit.
const OCCURRENCE_INSERT_CHUNK = 500;

const SCHEDULE_FIELDS = [
  'day_of_month',
  'frequency',
  'interval_count',
  'start_date',
  'end_date',
  'total_occurrences',
  'starting_occurrence_number',
] as const;

export interface RecurringTemplateFilters {
  status?: 'active' | 'paused' | 'completed' | 'cancelled' | 'all';
  hideCancelled?: boolean;
  type?: 'expense' | 'income';
  search?: string;
  page?: number;
  limit?: number;
  /** Rows to skip; overrides `page` for lists that show other rows before the templates. */
  offset?: number;
}

interface FindAllRecurringTemplatesResult {
  templates: RecurringTemplateOutput[];
  total: number;
  page: number;
  limit: number;
}

function isSettled(plan: { rows: unknown[]; exhausted: boolean }, hasPending: boolean): boolean {
  return plan.exhausted && plan.rows.length === 0 && !hasPending;
}

export class RecurringTemplateService {
  private schema = getActiveSchema();
  private db: IDatabase;
  private workspaceMetaService: WorkspaceMetaService;

  constructor(db: IDatabase) {
    this.db = db;
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  private async invalidateWorkspaceCache(workspaceId: string): Promise<void> {
    await invalidateTags([CacheTags.workspace(workspaceId)]);
  }

  private mapTemplateOutput(
    template: RecurringTemplateWithRelations,
    occurrenceStats: RecurringOccurrenceStats
  ): RecurringTemplateOutput {
    return mapRecurringTemplateOutput(template, occurrenceStats);
  }

  private async validateTemplateReferences(
    workspaceId: string,
    references: {
      categoryId?: string;
      accountId?: string;
    }
  ): Promise<void> {
    const { categoryId, accountId } = references;

    if (categoryId !== undefined) {
      const category = await this.db.query.categories.findFirst({
        where: and(
          eq(this.schema.categories.id, categoryId),
          eq(this.schema.categories.workspace_id, workspaceId),
          eq(this.schema.categories.is_active, true)
        ),
      });

      if (!category) {
        throw new RecurringServiceError(
          ServiceErrorCode.CATEGORY_NOT_FOUND,
          'Category not found',
          404
        );
      }
    }

    if (accountId !== undefined) {
      const account = await this.db.query.accounts.findFirst({
        where: and(
          eq(this.schema.accounts.id, accountId),
          eq(this.schema.accounts.workspace_id, workspaceId),
          sql`${this.schema.accounts.deleted_at} IS NULL`
        ),
      });

      if (!account) {
        throw new RecurringServiceError(
          ServiceErrorCode.ACCOUNT_NOT_FOUND,
          'Account not found',
          404
        );
      }

      if (account.status === 'closed') {
        throw new RecurringServiceError(
          ServiceErrorCode.ACCOUNT_CLOSED,
          'Cannot use a deactivated account',
          400
        );
      }
    }
  }

  private getEmptyOccurrenceStats(): RecurringOccurrenceStats {
    return {
      pendingCount: 0,
      confirmedCount: 0,
      skippedCount: 0,
      nextDueDate: null,
    };
  }

  private async getOccurrenceStatsByTemplateIds(workspaceId: string, templateIds: string[]) {
    if (templateIds.length === 0) {
      return new Map<string, RecurringOccurrenceStats>();
    }

    const rows = await (this.db as any)
      .select({
        template_id: this.schema.recurringOccurrences.template_id,
        pending_count: sql<number>`COALESCE(SUM(CASE WHEN ${this.schema.recurringOccurrences.status} = 'pending' THEN 1 ELSE 0 END), 0)`,
        confirmed_count: sql<number>`COALESCE(SUM(CASE WHEN ${this.schema.recurringOccurrences.status} = 'confirmed' THEN 1 ELSE 0 END), 0)`,
        skipped_count: sql<number>`COALESCE(SUM(CASE WHEN ${this.schema.recurringOccurrences.status} = 'skipped' THEN 1 ELSE 0 END), 0)`,
        next_due_date: sql<
          string | null
        >`MIN(CASE WHEN ${this.schema.recurringOccurrences.status} = 'pending' THEN ${this.schema.recurringOccurrences.due_date} ELSE NULL END)`,
      })
      .from(this.schema.recurringOccurrences)
      .where(
        and(
          eq(this.schema.recurringOccurrences.workspace_id, workspaceId),
          inArray(this.schema.recurringOccurrences.template_id, templateIds)
        )
      )
      .groupBy(this.schema.recurringOccurrences.template_id);

    const map = new Map<string, RecurringOccurrenceStats>();
    for (const row of rows as Array<{
      template_id: string;
      pending_count: number;
      confirmed_count: number;
      skipped_count: number;
      next_due_date: string | null;
    }>) {
      map.set(row.template_id, {
        pendingCount: Number(row.pending_count || 0),
        confirmedCount: Number(row.confirmed_count || 0),
        skippedCount: Number(row.skipped_count || 0),
        nextDueDate: row.next_due_date || null,
      });
    }

    return map;
  }

  async create(input: CreateRecurringTemplateInput): Promise<RecurringTemplateOutput> {
    const validated = parse(createRecurringTemplateSchema, input);
    await this.validateTemplateReferences(validated.workspace_id, {
      categoryId: validated.category_id,
      accountId: validated.account_id,
    });
    await assertCategoriesAllowed([validated.category_id]);

    const templateId = nanoid();
    const todayIso = await this.workspaceMetaService.getWorkspaceToday(validated.workspace_id);

    const createdTemplate = runTransaction(this.db, (tx) => {
      tx.insert(this.schema.recurringTemplates)
        .values({
          id: templateId,
          workspace_id: validated.workspace_id,
          created_by_user_id: validated.created_by_user_id,
          name: validated.name,
          type: validated.type,
          amount: validated.amount,
          currency: validated.currency,
          category_id: validated.category_id,
          account_id: validated.account_id,
          day_of_month: validated.day_of_month ?? 0,
          frequency: validated.frequency,
          interval_count: validated.interval_count,
          start_date: validated.start_date,
          end_date: validated.end_date ?? null,
          total_occurrences: validated.total_occurrences ?? null,
          is_installment: validated.is_installment,
          installment_label: validated.installment_label ?? null,
          starting_occurrence_number: validated.starting_occurrence_number,
          description: validated.description ?? null,
          status: validated.status,
          created_at: new Date(),
          updated_at: new Date(),
        })
        .run();

      const template = tx.query.recurringTemplates
        .findFirst({
          where: and(
            eq(this.schema.recurringTemplates.id, templateId),
            eq(this.schema.recurringTemplates.workspace_id, validated.workspace_id)
          ),
        })
        .sync();

      if (!template) {
        throw new RecurringServiceError(
          ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
          'Recurring template not found after creation',
          404
        );
      }

      if (template.status === 'active') {
        const plan = this.planOccurrences(template as RecurringTemplate, null, todayIso);
        if (plan.rows.length > 0) {
          tx.insert(this.schema.recurringOccurrences).values(plan.rows).onConflictDoNothing().run();
        }
        if (isSettled(plan, false)) {
          tx.update(this.schema.recurringTemplates)
            .set({ status: 'completed', updated_at: new Date() })
            .where(eq(this.schema.recurringTemplates.id, template.id))
            .run();
        }
      }

      return template as RecurringTemplate;
    });

    void logAuditEvent({
      workspaceId: validated.workspace_id,
      userId: validated.created_by_user_id,
      action: 'recurring_template.create',
      entityType: 'recurring_template',
      entityId: templateId,
      newValue: {
        name: validated.name,
        type: validated.type,
        amount: validated.amount,
        currency: validated.currency,
        day_of_month: validated.day_of_month,
        start_date: validated.start_date,
      },
    });

    await this.invalidateWorkspaceCache(validated.workspace_id);

    const result = await this.findById(createdTemplate.id, validated.workspace_id);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    return result;
  }

  async findAll(
    workspaceId: string,
    filters: RecurringTemplateFilters = {},
    perf?: PerfCollector
  ): Promise<FindAllRecurringTemplatesResult> {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const offset = filters.offset !== undefined ? Math.max(0, filters.offset) : (page - 1) * limit;

    const normalizedFilters = {
      status: filters.status ?? 'all',
      hideCancelled: filters.hideCancelled ?? false,
      type: filters.type,
      search: filters.search,
      page,
      limit,
      offset,
    };

    const cacheKey = CacheKeys.recurring(workspaceId, hashFilters(normalizedFilters));

    return cacheOrFetch(cacheKey, { ttl: 1800, tags: [CacheTags.workspace(workspaceId)] }, () =>
      trackQuery('RecurringTemplateService.findAll', perf, async () => {
        const conditions = [eq(this.schema.recurringTemplates.workspace_id, workspaceId)];
        if (filters.status && filters.status !== 'all') {
          conditions.push(eq(this.schema.recurringTemplates.status, filters.status));
        }
        if (filters.hideCancelled) {
          conditions.push(ne(this.schema.recurringTemplates.status, 'cancelled'));
        }
        if (filters.type) {
          conditions.push(eq(this.schema.recurringTemplates.type, filters.type));
        }
        if (filters.search) {
          conditions.push(like(this.schema.recurringTemplates.name, `%${filters.search}%`));
        }

        const templates = await this.db.query.recurringTemplates.findMany({
          where: and(...conditions),
          with: {
            category: true,
            account: true,
          },
          orderBy: [desc(this.schema.recurringTemplates.created_at)],
          limit,
          offset,
        });

        const countResult = await (this.db as any)
          .select({ count: sql<number>`count(*)` })
          .from(this.schema.recurringTemplates)
          .where(and(...conditions));

        const templateIds = templates.map((template) => template.id);
        const statsMap = await this.getOccurrenceStatsByTemplateIds(workspaceId, templateIds);

        return {
          templates: templates.map((template) =>
            this.mapTemplateOutput(
              template,
              statsMap.get(template.id) ?? this.getEmptyOccurrenceStats()
            )
          ),
          total: countResult[0]?.count ?? 0,
          page,
          limit,
        };
      })
    );
  }

  async findById(id: string, workspaceId: string): Promise<RecurringTemplateOutput | null> {
    const template = await this.db.query.recurringTemplates.findFirst({
      where: and(
        eq(this.schema.recurringTemplates.id, id),
        eq(this.schema.recurringTemplates.workspace_id, workspaceId)
      ),
      with: {
        category: true,
        account: true,
      },
    });

    if (!template) {
      return null;
    }

    const statsMap = await this.getOccurrenceStatsByTemplateIds(workspaceId, [id]);
    return this.mapTemplateOutput(template, statsMap.get(id) ?? this.getEmptyOccurrenceStats());
  }

  async hasTemplates(workspaceId: string): Promise<boolean> {
    const template = await this.db.query.recurringTemplates.findFirst({
      where: eq(this.schema.recurringTemplates.workspace_id, workspaceId),
      columns: {
        id: true,
      },
    });

    return !!template;
  }

  async update(
    id: string,
    workspaceId: string,
    data: UpdateRecurringTemplateInput,
    performedByUserId?: string
  ): Promise<RecurringTemplateOutput> {
    const validated = parse(updateRecurringTemplateSchema, data);

    if (validated.workspace_id !== workspaceId) {
      throw new RecurringServiceError(
        ServiceErrorCode.FORBIDDEN,
        'Workspace mismatch for recurring template update',
        403
      );
    }

    const existing = await this.db.query.recurringTemplates.findFirst({
      where: and(
        eq(this.schema.recurringTemplates.id, id),
        eq(this.schema.recurringTemplates.workspace_id, workspaceId)
      ),
    });

    if (!existing) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date(),
    };

    if (validated.category_id !== undefined || validated.account_id !== undefined) {
      await this.validateTemplateReferences(workspaceId, {
        categoryId: validated.category_id,
        accountId: validated.account_id,
      });
    }
    // Checked even when the category stays, so a token cannot edit outside its categories.
    await assertCategoriesAllowed([
      existing.category_id,
      validated.category_id ?? existing.category_id,
    ]);

    for (const key of [
      'name',
      'type',
      'amount',
      'currency',
      'category_id',
      'account_id',
      'day_of_month',
      'frequency',
      'interval_count',
      'start_date',
      'end_date',
      'total_occurrences',
      'is_installment',
      'installment_label',
      'starting_occurrence_number',
      'description',
    ] as const) {
      const value = validated[key];
      if (value !== undefined) {
        updatePayload[key] = value;
      }
    }

    const isPaused = existing.status === 'paused';
    const sentSchedule = SCHEDULE_FIELDS.filter(
      (field) => updatePayload[field] !== undefined && updatePayload[field] !== existing[field]
    );
    const savedPlan =
      isPaused || sentSchedule.length > 0
        ? await this.getPaymentPlan(existing as RecurringTemplate)
        : null;
    const scheduleEdit: Partial<PaymentSchedule> = Object.fromEntries(
      sentSchedule
        .filter((field) => updatePayload[field] !== savedPlan?.schedule[field])
        .map((field) => [field, updatePayload[field]])
    );
    if (savedPlan) {
      const edited = editedSchedule(savedPlan, scheduleEdit);
      updatePayload.start_date = edited.start_date;
      updatePayload.end_date = edited.end_date;
      this.assertNumberIsFree(savedPlan, scheduleEdit.starting_occurrence_number);
    }

    const mergedEndDate =
      updatePayload.end_date !== undefined ? updatePayload.end_date : existing.end_date;
    const mergedTotalOccurrences =
      updatePayload.total_occurrences !== undefined
        ? updatePayload.total_occurrences
        : existing.total_occurrences;
    const mergedInstallmentLabel =
      updatePayload.installment_label !== undefined
        ? updatePayload.installment_label
        : existing.installment_label;
    const mergedDescription =
      updatePayload.description !== undefined ? updatePayload.description : existing.description;

    // Validate final state after merge so partial updates (including explicit null clears)
    // cannot violate recurring template invariants.
    parse(createRecurringTemplateSchema, {
      workspace_id: existing.workspace_id,
      created_by_user_id: existing.created_by_user_id,
      name: updatePayload.name ?? existing.name,
      type: updatePayload.type ?? existing.type,
      amount: updatePayload.amount ?? existing.amount,
      currency: updatePayload.currency ?? existing.currency,
      category_id: updatePayload.category_id ?? existing.category_id,
      account_id: updatePayload.account_id ?? existing.account_id,
      day_of_month: (updatePayload.day_of_month ?? existing.day_of_month) || undefined,
      frequency: updatePayload.frequency ?? existing.frequency,
      interval_count: updatePayload.interval_count ?? existing.interval_count,
      start_date: updatePayload.start_date ?? existing.start_date,
      end_date: mergedEndDate ?? undefined,
      total_occurrences: mergedTotalOccurrences ?? undefined,
      is_installment: updatePayload.is_installment ?? existing.is_installment,
      installment_label: mergedInstallmentLabel ?? undefined,
      starting_occurrence_number:
        updatePayload.starting_occurrence_number ?? existing.starting_occurrence_number,
      description: mergedDescription ?? undefined,
      status: existing.status,
    });

    runTransaction(this.db, (tx) => {
      tx.update(this.schema.recurringTemplates)
        .set(updatePayload)
        .where(
          and(
            eq(this.schema.recurringTemplates.id, id),
            eq(this.schema.recurringTemplates.workspace_id, workspaceId)
          )
        )
        .run();
      if (savedPlan && ['active', 'paused'].includes(existing.status)) {
        const updated = { ...existing, ...updatePayload } as RecurringTemplate;
        this.replanPendingOccurrences(tx, updated, savedPlan, scheduleEdit);
      }
    });

    if (Object.keys(updatePayload).length > 1) {
      void logAuditEvent({
        workspaceId,
        userId: performedByUserId ?? existing.created_by_user_id,
        action: 'recurring_template.update',
        entityType: 'recurring_template',
        entityId: id,
        oldValue: existing as unknown as Record<string, unknown>,
        newValue: updatePayload,
      });
    }

    await this.invalidateWorkspaceCache(workspaceId);

    const result = await this.findById(id, workspaceId);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    return result;
  }

  async pause(
    id: string,
    workspaceId: string,
    performedByUserId?: string
  ): Promise<RecurringTemplateOutput> {
    const template = await this.findById(id, workspaceId);
    if (!template) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    if (template.status !== 'active') {
      throw new RecurringServiceError(
        ServiceErrorCode.CONFLICT,
        'Only active templates can be paused',
        409
      );
    }

    await this.db
      .update(this.schema.recurringTemplates)
      .set({ status: 'paused', updated_at: new Date() })
      .where(
        and(
          eq(this.schema.recurringTemplates.id, id),
          eq(this.schema.recurringTemplates.workspace_id, workspaceId)
        )
      );

    void logAuditEvent({
      workspaceId,
      userId: performedByUserId ?? template.created_by_user_id,
      action: 'recurring_template.pause',
      entityType: 'recurring_template',
      entityId: id,
    });

    await this.invalidateWorkspaceCache(workspaceId);

    const result = await this.findById(id, workspaceId);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    return result;
  }

  async resume(
    id: string,
    workspaceId: string,
    performedByUserId?: string
  ): Promise<ResumedRecurringTemplateOutput> {
    const template = await this.findById(id, workspaceId);
    if (!template) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    if (template.status !== 'paused') {
      throw new RecurringServiceError(
        ServiceErrorCode.CONFLICT,
        'Only paused templates can be resumed',
        409
      );
    }

    const plan = await this.getPaymentPlan(template);
    const { start_date, end_date } = plan.schedule;
    runTransaction(this.db, (tx) => {
      tx.update(this.schema.recurringTemplates)
        .set({ status: 'active', start_date, end_date, updated_at: new Date() })
        .where(
          and(
            eq(this.schema.recurringTemplates.id, id),
            eq(this.schema.recurringTemplates.workspace_id, workspaceId)
          )
        )
        .run();
      this.replanPendingOccurrences(
        tx,
        { ...template, start_date, end_date, status: 'active' },
        plan,
        {}
      );
    });

    void logAuditEvent({
      workspaceId,
      userId: performedByUserId ?? template.created_by_user_id,
      action: 'recurring_template.resume',
      entityType: 'recurring_template',
      entityId: id,
    });

    await this.invalidateWorkspaceCache(workspaceId);

    const result = await this.findById(id, workspaceId);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    return {
      ...result,
      nextPaymentDate: paymentOutlook(editedPayments(plan, {}), plan.today, false).next,
      missedWhilePaused: plan.missedWhilePaused,
    };
  }

  async cancel(
    id: string,
    workspaceId: string,
    performedByUserId?: string
  ): Promise<RecurringTemplateOutput> {
    const template = await this.findById(id, workspaceId);
    if (!template) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    if (template.status === 'cancelled') {
      throw new RecurringServiceError(
        ServiceErrorCode.TEMPLATE_ALREADY_CANCELLED,
        'Template is already cancelled',
        409
      );
    }

    await this.db
      .update(this.schema.recurringTemplates)
      .set({ status: 'cancelled', updated_at: new Date() })
      .where(
        and(
          eq(this.schema.recurringTemplates.id, id),
          eq(this.schema.recurringTemplates.workspace_id, workspaceId)
        )
      );

    const today = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    await this.db
      .delete(this.schema.recurringOccurrences)
      .where(
        and(
          eq(this.schema.recurringOccurrences.template_id, id),
          eq(this.schema.recurringOccurrences.workspace_id, workspaceId),
          eq(this.schema.recurringOccurrences.status, 'pending'),
          gt(this.schema.recurringOccurrences.due_date, today)
        )
      );

    void logAuditEvent({
      workspaceId,
      userId: performedByUserId ?? template.created_by_user_id,
      action: 'recurring_template.cancel',
      entityType: 'recurring_template',
      entityId: id,
    });

    await this.invalidateWorkspaceCache(workspaceId);

    const result = await this.findById(id, workspaceId);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    return result;
  }

  /**
   * End a template that another source now covers, such as a holding's schedule. Status becomes
   * `completed`; confirmed occurrences stay, pending ones after today go.
   */
  async complete(
    id: string,
    workspaceId: string,
    performedByUserId?: string
  ): Promise<RecurringTemplateOutput> {
    const template = await this.findById(id, workspaceId);
    if (!template) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }
    if (template.status !== 'active' && template.status !== 'paused') {
      throw new RecurringServiceError(
        ServiceErrorCode.CONFLICT,
        'Only active or paused templates can be marked completed',
        409
      );
    }

    const today = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    runTransaction(this.db, (tx) => {
      tx.update(this.schema.recurringTemplates)
        .set({ status: 'completed', updated_at: new Date() })
        .where(
          and(
            eq(this.schema.recurringTemplates.id, id),
            eq(this.schema.recurringTemplates.workspace_id, workspaceId)
          )
        )
        .run();
      tx.delete(this.schema.recurringOccurrences)
        .where(
          and(
            eq(this.schema.recurringOccurrences.template_id, id),
            eq(this.schema.recurringOccurrences.workspace_id, workspaceId),
            eq(this.schema.recurringOccurrences.status, 'pending'),
            gt(this.schema.recurringOccurrences.due_date, today)
          )
        )
        .run();
    });

    void logAuditEvent({
      workspaceId,
      userId: performedByUserId ?? template.created_by_user_id,
      action: 'recurring_template.complete',
      entityType: 'recurring_template',
      entityId: id,
    });

    await this.invalidateWorkspaceCache(workspaceId);

    const result = await this.findById(id, workspaceId);
    if (!result) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }
    return result;
  }

  async delete(
    id: string,
    workspaceId: string,
    performedByUserId?: string
  ): Promise<{ success: true }> {
    const template = await this.findById(id, workspaceId);
    if (!template) {
      throw new RecurringServiceError(
        ServiceErrorCode.RECURRING_TEMPLATE_NOT_FOUND,
        'Recurring template not found',
        404
      );
    }

    await this.db
      .delete(this.schema.recurringTemplates)
      .where(
        and(
          eq(this.schema.recurringTemplates.id, id),
          eq(this.schema.recurringTemplates.workspace_id, workspaceId)
        )
      );

    void logAuditEvent({
      workspaceId,
      userId: performedByUserId ?? template.created_by_user_id,
      action: 'recurring_template.delete',
      entityType: 'recurring_template',
      entityId: id,
      oldValue: template as unknown as Record<string, unknown>,
    });

    await this.invalidateWorkspaceCache(workspaceId);

    return { success: true };
  }

  async generateOccurrences(
    workspaceId: string,
    perf?: PerfCollector
  ): Promise<{ created: number }> {
    const templates = await trackQuery('RecurringTemplateService.generateOccurrences', perf, () =>
      this.db.query.recurringTemplates.findMany({
        where: and(
          eq(this.schema.recurringTemplates.workspace_id, workspaceId),
          eq(this.schema.recurringTemplates.status, 'active')
        ),
      })
    );

    if (templates.length === 0) {
      return { created: 0 };
    }

    const occurrences = this.schema.recurringOccurrences;
    const templateTable = this.schema.recurringTemplates;
    const latestRows: Array<{ template_id: string; latest: number; pending: number }> = await (
      this.db as any
    )
      .select({
        template_id: occurrences.template_id,
        latest: sql<number>`MAX(${occurrences.occurrence_number})`,
        pending: sql<number>`SUM(CASE WHEN ${occurrences.status} = 'pending' THEN 1 ELSE 0 END)`,
      })
      .from(occurrences)
      .where(
        and(
          eq(occurrences.workspace_id, workspaceId),
          inArray(
            occurrences.template_id,
            templates.map((t) => t.id)
          )
        )
      )
      .groupBy(occurrences.template_id);
    const latestByTemplate = new Map(latestRows.map((row) => [row.template_id, row.latest]));
    const templatesWithPending = new Set(
      latestRows.filter((row) => Number(row.pending) > 0).map((row) => row.template_id)
    );

    const todayIso = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    const plans = templates.map((template) =>
      this.planOccurrences(
        template as RecurringTemplate,
        latestByTemplate.get(template.id) ?? null,
        todayIso
      )
    );
    const rows = plans.flatMap((plan) => plan.rows);
    const exhaustedIds = templates
      .filter((template, i) => isSettled(plans[i]!, templatesWithPending.has(template.id)))
      .map((template) => template.id);

    if (rows.length > 0 || exhaustedIds.length > 0) {
      const now = new Date();
      runTransaction(this.db, (tx) => {
        for (let i = 0; i < rows.length; i += OCCURRENCE_INSERT_CHUNK) {
          tx.insert(occurrences)
            .values(rows.slice(i, i + OCCURRENCE_INSERT_CHUNK))
            .onConflictDoNothing()
            .run();
        }
        if (exhaustedIds.length > 0) {
          tx.update(templateTable)
            .set({ status: 'completed', updated_at: now })
            .where(
              and(
                inArray(templateTable.id, exhaustedIds),
                eq(templateTable.workspace_id, workspaceId)
              )
            )
            .run();
        }
      });
      await this.invalidateWorkspaceCache(workspaceId);
    }

    return { created: rows.length };
  }

  private pendingRow(
    template: RecurringTemplate,
    occurrenceNumber: number,
    dueDate: string
  ): typeof recurringOccurrences.$inferInsert {
    return {
      id: nanoid(),
      template_id: template.id,
      workspace_id: template.workspace_id,
      due_date: dueDate,
      occurrence_number: occurrenceNumber,
      status: 'pending',
      created_at: new Date(),
      updated_at: new Date(),
    };
  }

  private planOccurrences(
    template: RecurringTemplate,
    latestOccurrenceNumber: number | null,
    todayIso: string
  ) {
    const startOccurrence = template.starting_occurrence_number || 1;
    let occurrenceNumber =
      latestOccurrenceNumber !== null ? latestOccurrenceNumber + 1 : startOccurrence;

    const lookaheadEnd = occurrenceLookaheadEnd(todayIso);

    const rows: Array<typeof recurringOccurrences.$inferInsert> = [];
    let exhausted = false;

    for (let i = 0; i < 240; i++) {
      const dueDate = dueDateOfNumber(template, occurrenceNumber);

      if (dueDate > lookaheadEnd) {
        break;
      }

      if (!shouldGenerateOccurrence(template, occurrenceNumber, dueDate)) {
        exhausted = true;
        break;
      }

      rows.push(this.pendingRow(template, occurrenceNumber, dueDate));

      occurrenceNumber += 1;
    }

    return { rows, exhausted };
  }

  async getPaymentHistories(
    workspaceId: string,
    templateIds: string[]
  ): Promise<Map<string, PaymentHistory>> {
    const histories = new Map<string, PaymentHistory>(
      templateIds.map((id) => [
        id,
        { doneOrSkippedNumbers: [], lastDoneOrSkippedDate: null, openWithOverdue: [] },
      ])
    );
    if (templateIds.length === 0) return histories;
    const occurrences = this.schema.recurringOccurrences;
    const rows = await this.db.query.recurringOccurrences.findMany({
      where: and(
        eq(occurrences.workspace_id, workspaceId),
        inArray(occurrences.template_id, templateIds)
      ),
      orderBy: [asc(occurrences.occurrence_number)],
      columns: { template_id: true, occurrence_number: true, due_date: true, status: true },
    });
    for (const row of rows) {
      const history = histories.get(row.template_id)!;
      if (row.status === 'pending') {
        history.openWithOverdue.push({ number: row.occurrence_number, dueDate: row.due_date });
      } else {
        history.doneOrSkippedNumbers.push(row.occurrence_number);
        history.lastDoneOrSkippedDate = row.due_date;
      }
    }
    return histories;
  }

  async getPaymentPlans(
    workspaceId: string,
    templates: RecurringTemplate[]
  ): Promise<Map<string, PaymentPlan>> {
    const [histories, timeZone] = await Promise.all([
      this.getPaymentHistories(
        workspaceId,
        templates.map(({ id }) => id)
      ),
      this.workspaceMetaService.getTimezone(workspaceId),
    ]);
    const today = getCurrentDateISO(timeZone);
    return new Map(
      templates.map((template) => {
        const plan = { schedule: template, history: histories.get(template.id)!, today };
        return [
          template.id,
          template.status === 'paused'
            ? planAfterPause(plan, getCurrentDateISO(timeZone, template.updated_at))
            : { ...plan, missedWhilePaused: 0 },
        ];
      })
    );
  }

  private async getPaymentPlan(template: RecurringTemplate): Promise<PaymentPlan> {
    return (await this.getPaymentPlans(template.workspace_id, [template])).get(template.id)!;
  }

  private assertNumberIsFree({ schedule, history }: SavedPlan, startingNumber?: number): void {
    if (startingNumber === undefined) return;
    const moved = startingNumber - schedule.starting_occurrence_number;
    const refusal = numberRefusal(schedule, history, nextNumber(schedule, history) + moved);
    if (refusal) throw new RecurringServiceError(ServiceErrorCode.VALIDATION_ERROR, refusal, 400);
  }

  private replanPendingOccurrences(
    tx: DbTransaction,
    template: RecurringTemplate,
    saved: SavedPlan,
    edit: Partial<PaymentSchedule>
  ): void {
    const occurrences = this.schema.recurringOccurrences;
    const lookaheadEnd = occurrenceLookaheadEnd(saved.today);
    const moved = template.starting_occurrence_number - saved.schedule.starting_occurrence_number;
    const openUpcoming = edit.start_date === undefined ? openUpcomingNumber(saved) : undefined;
    const planThroughNumber = Math.max(
      saved.history.doneOrSkippedNumbers.at(-1) ?? 0,
      (openUpcoming ?? 0) + moved
    );
    const rows: Array<typeof recurringOccurrences.$inferInsert> = [];
    let exhausted = true;
    for (const { number, dueDate } of editedPayments(saved, edit)) {
      if (rows.length > 0 && dueDate > lookaheadEnd && number > planThroughNumber) {
        exhausted = false;
        break;
      }
      rows.push(this.pendingRow(template, number, dueDate));
    }
    const settled = template.status === 'active' && isSettled({ rows, exhausted }, false);

    const dates = new Map(rows.map((row) => [row.occurrence_number, row.due_date]));
    const isPending = and(
      eq(occurrences.template_id, template.id),
      eq(occurrences.workspace_id, template.workspace_id),
      eq(occurrences.status, 'pending')
    );
    const staleNumbers = tx.query.recurringOccurrences
      .findMany({ where: isPending, columns: { occurrence_number: true, due_date: true } })
      .sync()
      .filter((row) => dates.get(row.occurrence_number) !== row.due_date)
      .map((row) => row.occurrence_number);
    for (let i = 0; i < staleNumbers.length; i += OCCURRENCE_INSERT_CHUNK) {
      const chunk = staleNumbers.slice(i, i + OCCURRENCE_INSERT_CHUNK);
      tx.delete(occurrences)
        .where(and(isPending, inArray(occurrences.occurrence_number, chunk)))
        .run();
    }
    for (let i = 0; i < rows.length; i += OCCURRENCE_INSERT_CHUNK) {
      tx.insert(occurrences)
        .values(rows.slice(i, i + OCCURRENCE_INSERT_CHUNK))
        .onConflictDoNothing()
        .run();
    }
    if (settled) {
      tx.update(this.schema.recurringTemplates)
        .set({ status: 'completed', updated_at: new Date() })
        .where(eq(this.schema.recurringTemplates.id, template.id))
        .run();
    }
  }
}
