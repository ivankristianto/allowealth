import { type DbTransaction, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { decimalAdd } from '@/lib/utils/decimal';
import { createLogger } from '@/lib/logger';
import { recordOutcome } from '@/lib/events';
import { sanitizeCellForCsv } from '@/lib/csv/sanitize-cell-for-csv';

const log = createLogger('transaction');
import { eq, and, or, gte, lte, desc, asc, sql, like, inArray, isNull } from 'drizzle-orm';
import { moneyCents, sumMoney } from './base/money-sql';
import { nanoid } from 'nanoid';
import { parse } from 'valibot';
import { CategoryService } from './category.service';
import { AccountService } from './account.service';
import {
  createTransactionSchema,
  createTransactionSchemaNoFutureDate,
  updateTransactionSchema,
  type CreateTransactionInput,
  type UpdateTransactionInput,
} from '@/lib/validation/transactions';
import {
  assertRetryMatches,
  isSameAmount,
  retryableTransactionId,
  type RetryIdentity,
} from './retry-safe-save';
import { TransactionServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';
import { syncCardBalances } from './card-balance.service';
import {
  applyTransferInTx,
  assertAnswered,
  balanceMovingTransferIds,
  cardBalanceUpdate,
  deletionRefusal,
  matchesSavedChoice,
  reviseTransferInTx,
  settleCardBalances,
  settleRecordedBalances,
  transferBalanceEffects,
  transferBalanceUpdates,
  transferNote,
  type TransferSide,
} from './transfer-balances';
import { isExchange, receivedAmount } from '@/lib/finance/exchange';
import { CacheKeys, CacheTags, hashFilters, invalidateTags } from '@/lib/cache';
import { cacheOrFetch } from '@/lib/cache/cache-or-fetch';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import { auditActorFields } from '@/lib/token-actor';
import {
  assertCategoriesAllowed,
  assertNoBulkWriteLimits,
  assertOwnTransaction,
  creatingAppPasswordId,
} from '@/lib/token-write-limits';
import { logAuditEvent } from '@/lib/audit-log';
import type { Transaction, TransactionHistoryResponse } from '@/lib/types/transaction';
import { isValidCurrency } from '@/lib/constants/currency';
import { isValidAmount, normalizeAmount, positiveAmountMessage } from '@/lib/validation/amount';

export { type CreateTransactionInput, type UpdateTransactionInput };

export interface CSVImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

/** The fields of a bulk-edit target that the per-row checks and audit diff read. */
interface BulkTarget {
  id: string;
  type: string;
  currency: string;
  to_amount: string | null;
  category_id: string | null;
  account_id: string;
  account: { currency: string } | null;
  toAccount: { currency: string } | null;
}

export interface BulkOperationResult {
  updated: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

export interface CSVRow {
  date: string;
  type: string;
  amount: string;
  currency: string;
  category: string;
  account: string;
  description: string;
  [key: string]: string; // Allow dynamic column access
}

interface TransactionInsertRow {
  id: string;
  workspace_id: string;
  created_by_user_id: string;
  type: 'expense' | 'income' | 'transfer';
  amount: string;
  currency: Currency;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  transaction_date: Date;
  description: string;
  created_at: Date;
  updated_at: Date;
}

export interface TransactionFilters {
  workspace_id: string;
  type?: 'expense' | 'income' | 'transfer';
  category_id?: string;
  category_ids?: string[]; // Multiple category filter
  account_id?: string;
  account_ids?: string[]; // Multiple account filter
  /** One account's ledger: rows it pays from or, for transfers, receives into */
  ledger_account_id?: string;
  created_by_user_id?: string;
  currency?: Currency;
  start_date?: Date;
  end_date?: Date;
  search?: string;
  include_deleted?: boolean;
  include_history_flag?: boolean;
  limit?: number;
  offset?: number;
}

interface MonthSummaryFilters {
  workspace_id: string;
  created_by_user_id?: string;
  currency?: Currency;
  account_id?: string;
  account_ids?: string[];
  include_deleted?: boolean;
  start_date: Date;
  end_date: Date;
}

/** The category a write lands in for the category limit; a transfer has none, even with a stale category_id. */
function limitedCategory(row: { type: string; category_id?: string | null }): string | null {
  return row.type === 'transfer' ? null : (row.category_id ?? null);
}

export const EXCHANGE_IMPORT_MESSAGE =
  'A transfer between accounts in different currencies is recorded with the Transfer form, not imported';

export const TRANSFER_TERMS_MESSAGE =
  'Change the accounts or amounts of a transfer from its transfer form';

const TRANSFER_TERM_FIELDS = [
  'type',
  'amount',
  'currency',
  'category_id',
  'account_id',
  'to_account_id',
] as const;

function changesTransferTerms(
  existing: Record<(typeof TRANSFER_TERM_FIELDS)[number], unknown>,
  update: Partial<Record<(typeof TRANSFER_TERM_FIELDS)[number], unknown>>
): boolean {
  const comparable = (field: string, value: unknown) =>
    field === 'amount' && typeof value === 'string' ? normalizeAmount(value) : value;
  return TRANSFER_TERM_FIELDS.some(
    (field) =>
      update[field] !== undefined &&
      comparable(field, update[field]) !== comparable(field, existing[field])
  );
}

/** A checked transaction and its audit row, ready for `insertPrepared`. */
export interface PreparedTransaction {
  values: ActiveSchema['transactions']['$inferInsert'] & {
    id: string;
    workspace_id: string;
    created_by_user_id: string;
  };
  audit: ActiveSchema['auditLogs']['$inferInsert'];
}

type ActiveSchema = ReturnType<typeof getActiveSchema>;
type TransactionRow = ActiveSchema['transactions']['$inferSelect'];

const RETRIED_FIELDS = [
  'created_by_user_id',
  'type',
  'currency',
  'category_id',
  'account_id',
  'to_account_id',
] as const;

function isSameTransaction(
  saved: TransactionRow,
  retried: ActiveSchema['transactions']['$inferInsert']
): boolean {
  return (
    RETRIED_FIELDS.every((field) => saved[field] === (retried[field] ?? null)) &&
    isSameAmount(saved.amount, retried.amount) &&
    (saved.description ?? '') === (retried.description ?? '') &&
    saved.transaction_date.getTime() === retried.transaction_date.getTime()
  );
}

export class TransactionService {
  /** Maximum IDs allowed per bulk operation */
  private static readonly BULK_OPERATION_LIMIT = 100;

  private get schema() {
    return getActiveSchema();
  }
  private db: IDatabase;
  private categoryService: CategoryService;
  private accountService: AccountService;
  private workspaceMetaService: WorkspaceMetaService;

  /**
   * Safely convert Date/number/string to ISO string.
   * SQLite may return integers instead of Date objects depending on driver config.
   */
  private toIsoString(value: Date | number | string | null | undefined): string | null {
    if (value == null) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'number') return new Date(value).toISOString();
    const asDate = new Date(value);
    return Number.isNaN(asDate.getTime()) ? null : asDate.toISOString();
  }

  /**
   * Create a new TransactionService with database injection
   * @param db - Database instance (injected for testability)
   */
  constructor(db: IDatabase) {
    this.db = db;
    this.categoryService = new CategoryService(db);
    this.accountService = new AccountService(db);
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  /** Transaction dates are stored as UTC midnight of the calendar day the user picked. */
  private async assertNotAfterWorkspaceToday(workspaceId: string, date: Date): Promise<void> {
    if (
      date.toISOString().slice(0, 10) >
      (await this.workspaceMetaService.getWorkspaceToday(workspaceId))
    ) {
      throw new TransactionServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Transaction date cannot be in the future',
        400
      );
    }
  }

  private async invalidateWorkspaceCaches(workspaceId: string): Promise<void> {
    await invalidateTags([CacheTags.workspace(workspaceId)]);
  }

  /**
   * Create a new transaction
   */
  async create(
    input: CreateTransactionInput,
    options: {
      skipDateValidation?: boolean;
      retry?: RetryIdentity;
      alreadyIncludedIn?: readonly TransferSide[];
      asksAboutSameDay?: boolean;
    } = {}
  ) {
    const { values, auditValue } = await this.validateCreate(input, options);
    if (options.retry) values.id = retryableTransactionId(values.workspace_id, options.retry);
    const { to_account_id: toAccountId } = values;
    const transfer =
      values.type === 'transfer' && toAccountId
        ? { ...values, to_account_id: toAccountId, to_amount: null }
        : null;
    const timeZone = await this.workspaceMetaService.getTimezone(values.workspace_id);
    const { alreadyIncludedIn } = options;
    const reportCreate = (reused: boolean) =>
      recordOutcome(() => ({
        entityType: transfer ? 'transfer' : 'transaction',
        entityIds: [values.id],
        effects: {
          transaction_created: !reused,
          retry_reused: reused,
          ...(transfer &&
            runTransaction(this.db, (tx) =>
              transferBalanceEffects(tx, values.workspace_id, values.id)
            )),
        },
      }));
    const savedTransaction = async () => {
      const saved = await this.findById(values.id, values.workspace_id);
      if (!saved) return saved;
      if (!transfer) {
        const card = runTransaction(this.db, (tx) =>
          cardBalanceUpdate(tx, values.workspace_id, values)
        );
        return card ? { ...saved, balance_updates: card } : saved;
      }
      const balance_updates = runTransaction(this.db, (tx) => transferBalanceUpdates(tx, transfer));
      return { ...saved, balance_updates };
    };

    const alreadySaved = runTransaction(this.db, (tx) => {
      const insert = tx.insert(this.schema.transactions).values(values);
      if (options.retry) {
        const inserted = insert
          .onConflictDoNothing({ target: this.schema.transactions.id })
          .returning({ id: this.schema.transactions.id })
          .all();
        if (inserted.length === 0) {
          return tx
            .select()
            .from(this.schema.transactions)
            .where(eq(this.schema.transactions.id, values.id))
            .get();
        }
      } else {
        insert.run();
      }
      if (transfer) {
        const { workspace_id: workspaceId, created_at: now } = transfer;
        const counted = settleRecordedBalances(tx, workspaceId, transfer, {
          timeZone,
          includedIn: alreadyIncludedIn,
          sameDayDefault: 'included',
        });
        applyTransferInTx(tx, workspaceId, transfer, now, counted);
      } else {
        if (options.asksAboutSameDay && values.type === 'income' && !alreadyIncludedIn) {
          assertAnswered(tx, values.workspace_id, { ...values, to_amount: null });
        }
        if (alreadyIncludedIn) {
          settleCardBalances(
            tx,
            values.workspace_id,
            { ...values, to_amount: null },
            alreadyIncludedIn
          );
        }
        syncCardBalances(tx, values.workspace_id);
      }
      return undefined;
    });

    if (alreadySaved) {
      const sameChoice =
        !alreadyIncludedIn ||
        runTransaction(this.db, (tx) =>
          matchesSavedChoice(tx, values.workspace_id, alreadySaved, timeZone, alreadyIncludedIn)
        );
      assertRetryMatches(alreadySaved, sameChoice && isSameTransaction(alreadySaved, values));
      reportCreate(true);
      await this.invalidateWorkspaceCaches(values.workspace_id);
      return savedTransaction();
    }
    reportCreate(false);

    // Log audit event for transaction creation (fire-and-forget)
    void logAuditEvent({
      workspaceId: values.workspace_id,
      userId: values.created_by_user_id,
      action: 'create',
      entityType: 'transaction',
      entityId: values.id,
      newValue: auditValue,
    });

    await this.invalidateWorkspaceCaches(values.workspace_id);

    return savedTransaction();
  }

  /**
   * Runs every check of `create` and returns the rows to write, so a caller can insert them in
   * its own `runTransaction` with `insertPrepared`. It does not invalidate caches.
   */
  async prepareCreate(
    input: CreateTransactionInput & { type: 'expense' | 'income' },
    options: { skipDateValidation?: boolean } = {}
  ): Promise<PreparedTransaction> {
    const { values, auditValue } = await this.validateCreate(input, options);
    return {
      values,
      audit: {
        id: nanoid(),
        workspace_id: values.workspace_id,
        user_id: values.created_by_user_id,
        action: 'create',
        entity_type: 'transaction',
        ...auditActorFields(),
        entity_id: values.id,
        old_value: null,
        new_value: JSON.stringify(auditValue),
      },
    };
  }

  /** Writes a prepared transaction and its audit row inside the caller's database transaction. */
  insertPrepared(tx: DbTransaction, prepared: PreparedTransaction): void {
    tx.insert(this.schema.transactions).values(prepared.values).run();
    tx.insert(this.schema.auditLogs).values(prepared.audit).run();
    syncCardBalances(tx, prepared.values.workspace_id);
  }

  private async validateCreate(
    input: CreateTransactionInput,
    options: { skipDateValidation?: boolean }
  ) {
    // Validate input using the transaction schema
    const createSchema = options.skipDateValidation
      ? createTransactionSchemaNoFutureDate
      : createTransactionSchema;
    // Without a date the transaction lands on the workspace's today, not the server's UTC day
    const validated = parse(createSchema, {
      ...input,
      transaction_date:
        input.transaction_date ??
        new Date(
          `${await this.workspaceMetaService.getWorkspaceToday(input.workspace_id)}T00:00:00.000Z`
        ),
    });
    if (!options.skipDateValidation) {
      await this.assertNotAfterWorkspaceToday(validated.workspace_id, validated.transaction_date);
    }

    // For non-transfer transactions, verify category exists and belongs to workspace
    if (validated.type !== 'transfer' && validated.category_id) {
      const category = await this.categoryService.findById(
        validated.category_id,
        validated.workspace_id
      );
      if (!category) {
        throw new TransactionServiceError(
          ServiceErrorCode.CATEGORY_NOT_FOUND,
          'Category not found',
          404
        );
      }
      if (!category.is_active) {
        throw new TransactionServiceError(
          ServiceErrorCode.CATEGORY_INACTIVE,
          'Category is inactive',
          400
        );
      }
    }
    await assertCategoriesAllowed([limitedCategory(validated)]);

    // Verify source account exists, belongs to workspace, and is active
    const account = await this.accountService.findByIdIncludingClosed(
      validated.account_id,
      validated.workspace_id
    );
    if (!account) {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_NOT_FOUND,
        'Account not found',
        404
      );
    }
    if (account.status === 'closed') {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'Cannot create transaction — source account is deactivated',
        400
      );
    }
    if (validated.currency !== account.currency) {
      throw new TransactionServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Transaction currency must match source account currency',
        400
      );
    }

    // For transfers, verify destination account exists and is active
    if (validated.type === 'transfer' && validated.to_account_id) {
      const toAccount = await this.accountService.findByIdIncludingClosed(
        validated.to_account_id,
        validated.workspace_id
      );
      if (!toAccount) {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_NOT_FOUND,
          'Destination account not found',
          404
        );
      }
      if (toAccount.status === 'closed') {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_CLOSED,
          'Cannot create transfer — destination account is deactivated',
          400
        );
      }
      if (toAccount.currency !== account.currency) {
        throw new TransactionServiceError(
          ServiceErrorCode.VALIDATION_ERROR,
          'Transfer accounts must use the same currency',
          400
        );
      }
    }

    const values = {
      id: nanoid(),
      workspace_id: validated.workspace_id,
      created_by_user_id: validated.created_by_user_id,
      type: validated.type,
      amount: validated.amount,
      currency: validated.currency,
      category_id: validated.category_id || null,
      account_id: validated.account_id,
      to_account_id: validated.to_account_id || null,
      transaction_date: validated.transaction_date,
      description: validated.description,
      created_by_token_id: creatingAppPasswordId(),
      created_at: new Date(),
      updated_at: new Date(),
    } satisfies typeof this.schema.transactions.$inferInsert;
    const auditValue = {
      type: validated.type,
      amount: validated.amount,
      currency: validated.currency,
      category_id: validated.category_id || null,
      account_id: validated.account_id,
      to_account_id: validated.to_account_id || null,
      description: validated.description || null,
      transaction_date: validated.transaction_date.toISOString(),
    };
    return { values, auditValue };
  }

  /**
   * Find transaction by ID (with relations)
   * Excludes soft-deleted transactions
   */
  async findById(id: string, workspaceId: string, perf?: PerfCollector) {
    return trackQuery('TransactionService.findById', perf, async () => {
      const result = await this.db.query.transactions.findFirst({
        where: and(
          eq(this.schema.transactions.id, id),
          eq(this.schema.transactions.workspace_id, workspaceId),
          sql`${this.schema.transactions.deleted_at} IS NULL`
        ),
        with: {
          category: true,
          account: true,
          toAccount: true,
        },
      });

      return result;
    });
  }

  /**
   * Find all transactions with filters
   * Results are cached for 30 minutes (shorter TTL due to many filter combinations)
   */
  async findAll(filters: TransactionFilters, perf?: PerfCollector) {
    const filtersHash = hashFilters(filters as unknown as Record<string, unknown>);
    const cacheKey = CacheKeys.transactions(filters.workspace_id, filtersHash);

    return cacheOrFetch(
      cacheKey,
      { ttl: 1800, tags: [CacheTags.workspace(filters.workspace_id)] },
      () =>
        trackQuery('TransactionService.findAll', perf, () => this.fetchTransactionsFromDb(filters))
    );
  }

  /**
   * Fetch transactions from database (no caching)
   * Excludes soft-deleted transactions by default; pass include_deleted: true to include them
   */
  private buildFilterConditions(filters: Omit<TransactionFilters, 'limit' | 'offset'>) {
    const conditions = [eq(this.schema.transactions.workspace_id, filters.workspace_id)];
    const includeDeleted = filters.include_deleted ?? false;

    if (!includeDeleted) {
      conditions.push(sql`${this.schema.transactions.deleted_at} IS NULL`);
    }

    if (filters.type) {
      conditions.push(eq(this.schema.transactions.type, filters.type));
    }

    if (filters.category_id) {
      conditions.push(eq(this.schema.transactions.category_id, filters.category_id));
    }

    if (filters.category_ids && filters.category_ids.length > 0) {
      conditions.push(inArray(this.schema.transactions.category_id, filters.category_ids));
    }

    if (filters.account_id) {
      conditions.push(eq(this.schema.transactions.account_id, filters.account_id));
    }

    if (filters.account_ids && filters.account_ids.length > 0) {
      conditions.push(inArray(this.schema.transactions.account_id, filters.account_ids));
    }

    if (filters.ledger_account_id) {
      conditions.push(
        or(
          eq(this.schema.transactions.account_id, filters.ledger_account_id),
          eq(this.schema.transactions.to_account_id, filters.ledger_account_id)
        )!
      );
    }

    if (filters.created_by_user_id) {
      conditions.push(eq(this.schema.transactions.created_by_user_id, filters.created_by_user_id));
    }

    if (filters.currency) {
      conditions.push(eq(this.schema.transactions.currency, filters.currency));
    }

    if (filters.start_date) {
      conditions.push(gte(this.schema.transactions.transaction_date, filters.start_date));
    }

    if (filters.end_date) {
      conditions.push(lte(this.schema.transactions.transaction_date, filters.end_date));
    }

    if (filters.search) {
      conditions.push(like(this.schema.transactions.description, `%${filters.search}%`));
    }

    return conditions;
  }

  private async fetchTransactionsFromDb(
    filters: TransactionFilters,
    { paginate = true }: { paginate?: boolean } = {}
  ) {
    const conditions = this.buildFilterConditions(filters);

    // Drizzle relational query `extras` not typeable with dynamic composition
    const queryOptions: Record<string, any> = {
      where: and(...conditions),
      with: {
        category: true,
        account: true,
        toAccount: true,
        createdBy: {
          columns: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [
        desc(this.schema.transactions.transaction_date),
        desc(this.schema.transactions.created_at),
      ],
    };

    if (paginate) {
      queryOptions.limit = filters.limit || 50;
      queryOptions.offset = filters.offset || 0;
    }

    const extras: Record<string, any> = {
      // NOTE: Raw SQL names required — Drizzle schema refs resolve incorrectly in relational query extras
      is_recurring: sql<number>`EXISTS (
        SELECT 1 FROM recurring_occurrences
        WHERE recurring_occurrences.transaction_id = transactions.id
        AND recurring_occurrences.workspace_id = transactions.workspace_id
        LIMIT 1
      )`.as('is_recurring'),
    };

    if (filters.include_history_flag) {
      extras.has_history = sql<number>`EXISTS (
          SELECT 1 FROM audit_logs
          WHERE audit_logs.entity_type = 'transaction'
          AND audit_logs.entity_id = transactions.id
          AND audit_logs.workspace_id = transactions.workspace_id
          AND audit_logs.action IN ('update', 'delete')
          LIMIT 1
        )`.as('has_history');
    }

    queryOptions.extras = extras;

    const result = await this.db.query.transactions.findMany(queryOptions);

    return result;
  }

  async getMonthSummary(filters: MonthSummaryFilters, perf?: PerfCollector) {
    const conditions = this.buildFilterConditions({
      ...filters,
      include_deleted: false,
    });

    const tx = this.schema.transactions;
    const rows = await trackQuery('TransactionService.getMonthSummary', perf, () =>
      (this.db as any)
        .select({
          income: sumMoney(
            sql`CASE WHEN ${tx.type} = 'income' THEN ${moneyCents(tx.amount)} ELSE 0 END`
          ),
          expenses: sumMoney(
            sql`CASE WHEN ${tx.type} = 'expense' THEN ABS(${moneyCents(tx.amount)}) ELSE 0 END`
          ),
          expense_count: sql<number>`COALESCE(SUM(CASE WHEN ${tx.type} = 'expense' THEN 1 ELSE 0 END), 0)`,
        })
        .from(tx)
        .where(and(...conditions))
    );
    const summary = (rows as Array<{ income: string; expenses: string; expense_count: number }>)[0];

    return {
      income: Number(summary?.income ?? 0),
      expenses: Number(summary?.expenses ?? 0),
      transactionCount: Number(summary?.expense_count ?? 0),
    };
  }

  /**
   * Sum of absolute amounts and row count per stored transaction date, for the date headers of a
   * paginated list.
   * Callers key the rows with the same date helper the list groups by.
   */
  async getDailyTotals(
    filters: Omit<TransactionFilters, 'limit' | 'offset'>,
    perf?: PerfCollector
  ): Promise<Array<{ date: Date; total: number; count: number }>> {
    const conditions = this.buildFilterConditions(filters);
    const tx = this.schema.transactions;
    const rows = await trackQuery('TransactionService.getDailyTotals', perf, () =>
      (this.db as any)
        .select({
          date: tx.transaction_date,
          total: sumMoney(sql`ABS(${moneyCents(tx.amount)})`),
          count: sql<number>`count(*)`,
        })
        .from(tx)
        .where(and(...conditions))
        .groupBy(tx.transaction_date)
    );

    return (rows as Array<{ date: Date; total: string; count: number }>).map((row) => ({
      date: row.date,
      total: Number(row.total),
      count: Number(row.count),
    }));
  }

  /**
   * Each account's net movement from `startDate` up to its own cutoff, from its own side:
   * income and transfers in count up, the rest down. Only accounts with a transaction between
   * `startDate` and `periodEnd` get an entry; the rest have nothing to check against.
   */
  async getAccountNetFlows(
    workspaceId: string,
    untilByAccount: Map<string, Date>,
    startDate: Date,
    periodEnd: Date,
    perf?: PerfCollector
  ): Promise<Map<string, number>> {
    const accountIds = [...untilByAccount.keys()];
    if (accountIds.length === 0) return new Map();
    const tx = this.schema.transactions;
    const inPeriod = [
      eq(tx.workspace_id, workspaceId),
      sql`${tx.deleted_at} IS NULL`,
      gte(tx.transaction_date, startDate),
      lte(tx.transaction_date, periodEnd),
    ];
    const cents = sql`ABS(${moneyCents(tx.amount)})`;
    // Per day, so each account can stop at its own cutoff
    const [paid, received] = await trackQuery('TransactionService.getAccountNetFlows', perf, () =>
      Promise.all([
        (this.db as any)
          .select({
            accountId: tx.account_id,
            date: tx.transaction_date,
            net: sumMoney(sql`CASE WHEN ${tx.type} = 'income' THEN ${cents} ELSE -${cents} END`),
          })
          .from(tx)
          .where(and(...inPeriod, inArray(tx.account_id, accountIds)))
          .groupBy(tx.account_id, tx.transaction_date),
        (this.db as any)
          .select({
            accountId: tx.to_account_id,
            date: tx.transaction_date,
            net: sumMoney(sql`ABS(${moneyCents(sql`COALESCE(${tx.to_amount}, ${tx.amount})`)})`),
          })
          .from(tx)
          .where(
            and(
              ...inPeriod,
              eq(tx.type, 'transfer'),
              inArray(tx.to_account_id, accountIds),
              sql`${tx.to_account_id} != ${tx.account_id}`
            )
          )
          .groupBy(tx.to_account_id, tx.transaction_date),
      ])
    );
    const totals = new Map<string, number>();
    for (const row of [...paid, ...received] as Array<{
      accountId: string;
      date: Date;
      net: string;
    }>) {
      const until = untilByAccount.get(row.accountId);
      if (!until) continue;
      const counted = new Date(row.date) <= until ? Math.round(Number(row.net) * 100) : 0;
      totals.set(row.accountId, (totals.get(row.accountId) ?? 0) + counted);
    }
    return new Map([...totals].map(([id, total]) => [id, total / 100]));
  }

  /** Signed net per day for one account's ledger: money in is positive, money out negative. */
  async getLedgerDailyTotals(
    filters: Omit<TransactionFilters, 'limit' | 'offset'> & { ledger_account_id: string },
    perf?: PerfCollector
  ): Promise<Array<{ date: Date; total: number; count: number }>> {
    const conditions = this.buildFilterConditions(filters);
    const tx = this.schema.transactions;
    const cents = sql`ABS(${moneyCents(tx.amount)})`;
    const receivedCents = sql`ABS(${moneyCents(sql`COALESCE(${tx.to_amount}, ${tx.amount})`)})`;
    // A transfer to itself counts as money out, as the row shows it
    const isInflow = sql`(${tx.type} = 'income' OR (${tx.type} = 'transfer' AND ${tx.to_account_id} = ${filters.ledger_account_id} AND ${tx.account_id} != ${filters.ledger_account_id}))`;
    const rows = await trackQuery('TransactionService.getLedgerDailyTotals', perf, () =>
      (this.db as any)
        .select({
          date: tx.transaction_date,
          total: sumMoney(
            sql`CASE WHEN ${tx.type} = 'income' THEN ${cents} WHEN ${isInflow} THEN ${receivedCents} ELSE -${cents} END`
          ),
          count: sql<number>`count(*)`,
        })
        .from(tx)
        .where(and(...conditions))
        .groupBy(tx.transaction_date)
    );

    return (rows as Array<{ date: Date; total: string; count: number }>).map((row) => ({
      date: row.date,
      total: Number(row.total),
      count: Number(row.count),
    }));
  }

  /**
   * Get distinct months that have transactions (SQL aggregation).
   * Returns month keys in MM-YYYY format with labels.
   *
   * Replaces the pattern of fetching 10,000 rows and extracting months in JS,
   * reducing CPU time from ~30-80ms to ~2ms (measured on the former Workers deployment).
   */
  async getAvailableMonths(
    workspaceId: string,
    filters?: {
      created_by_user_id?: string;
      currency?: Currency;
    },
    perf?: PerfCollector
  ): Promise<Array<{ key: string; label: string }>> {
    const tx = this.schema.transactions;
    const conditions = [eq(tx.workspace_id, workspaceId), sql`${tx.deleted_at} IS NULL`];

    if (filters?.created_by_user_id) {
      conditions.push(eq(tx.created_by_user_id, filters.created_by_user_id));
    }
    if (filters?.currency) {
      conditions.push(eq(tx.currency, filters.currency));
    }

    // transaction_date is stored as Unix epoch seconds, so 'unixepoch' modifier is required
    const monthExpr = sql<number>`CAST(strftime('%m', ${tx.transaction_date}, 'unixepoch') AS INTEGER)`;
    const yearExpr = sql<number>`CAST(strftime('%Y', ${tx.transaction_date}, 'unixepoch') AS INTEGER)`;

    const rows = await trackQuery('TransactionService.getAvailableMonths', perf, () =>
      (this.db as any)
        .select({ month: monthExpr, year: yearExpr })
        .from(tx)
        .where(and(...conditions))
        .groupBy(yearExpr, monthExpr)
        .orderBy(sql`${yearExpr} DESC`, sql`${monthExpr} DESC`)
    );

    return (rows as Array<{ month: number; year: number }>).map((row) => {
      const key = `${String(row.month).padStart(2, '0')}-${row.year}`;
      const date = new Date(row.year, row.month - 1, 1);
      const label = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      return { key, label };
    });
  }

  /**
   * Get distinct transaction members (users who created transactions).
   * Returns user IDs and names via a SQL JOIN + DISTINCT.
   *
   * Replaces iterating over 10,000 rows in JS to extract unique member names.
   */
  async getTransactionMembers(
    workspaceId: string,
    filters?: {
      currency?: Currency;
    },
    perf?: PerfCollector
  ): Promise<Array<{ id: string; name: string }>> {
    const tx = this.schema.transactions;
    const users = this.schema.users;
    const conditions = [
      eq(tx.workspace_id, workspaceId),
      sql`${tx.deleted_at} IS NULL`,
      sql`${tx.created_by_user_id} IS NOT NULL`,
    ];

    if (filters?.currency) {
      conditions.push(eq(tx.currency, filters.currency));
    }

    const rows = await trackQuery('TransactionService.getTransactionMembers', perf, () =>
      (this.db as any)
        .selectDistinct({
          id: tx.created_by_user_id,
          name: users.name,
        })
        .from(tx)
        .innerJoin(users, eq(tx.created_by_user_id, users.id))
        .where(and(...conditions))
    );

    return (rows as Array<{ id: string; name: string | null }>).map((row) => ({
      id: row.id,
      name: row.name?.trim() || 'Unknown',
    }));
  }

  /**
   * Update transaction
   */
  async update(
    id: string,
    workspaceId: string,
    input: UpdateTransactionInput,
    userId?: string
  ): ReturnType<typeof this.findById> {
    // Validate input using the transaction schema
    const validated = parse(updateTransactionSchema, input);
    if (validated.transaction_date !== undefined) {
      await this.assertNotAfterWorkspaceToday(workspaceId, validated.transaction_date);
    }

    // Fetch current transaction for diff computation
    const existing = await this.findById(id, workspaceId);
    if (!existing) {
      throw new TransactionServiceError(
        ServiceErrorCode.TRANSACTION_NOT_FOUND,
        'Transaction not found',
        404
      );
    }
    await assertOwnTransaction(existing);
    const existingIsExchange = isExchange(existing);
    const movedBalances =
      existing.type === 'transfer' &&
      runTransaction(this.db, (tx) => balanceMovingTransferIds(tx, [id]).size > 0);
    if (movedBalances && changesTransferTerms(existing, validated)) {
      throw new TransactionServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        TRANSFER_TERMS_MESSAGE,
        400
      );
    }

    // Verify category if being updated
    if (validated.category_id !== undefined) {
      const category = await this.categoryService.findById(validated.category_id, workspaceId);
      if (!category) {
        throw new TransactionServiceError(
          ServiceErrorCode.CATEGORY_NOT_FOUND,
          'Category not found',
          404
        );
      }
      if (!category.is_active) {
        throw new TransactionServiceError(
          ServiceErrorCode.CATEGORY_INACTIVE,
          'Category is inactive',
          400
        );
      }
    }
    // Both states are checked, so a token can neither edit outside its categories nor
    // turn a transaction into or out of a transfer.
    await assertCategoriesAllowed([
      limitedCategory(existing),
      limitedCategory({
        type: validated.type ?? existing.type,
        category_id: validated.category_id ?? existing.category_id,
      }),
    ]);

    // Verify account if being updated
    let sourceAccountForValidation = existing.account;
    if (validated.account_id !== undefined) {
      const account = await this.accountService.findByIdIncludingClosed(
        validated.account_id,
        workspaceId
      );
      if (!account) {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_NOT_FOUND,
          'Account not found',
          404
        );
      }
      if (account.status === 'closed') {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_CLOSED,
          'Cannot update transaction — source account is deactivated',
          400
        );
      }
      sourceAccountForValidation = account;
    }

    // Verify destination account if being updated
    let destinationAccountForValidation = existing.toAccount;
    if (validated.to_account_id !== undefined && validated.to_account_id !== null) {
      const toAccount = await this.accountService.findByIdIncludingClosed(
        validated.to_account_id,
        workspaceId
      );
      if (!toAccount) {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_NOT_FOUND,
          'Destination account not found',
          404
        );
      }
      if (toAccount.status === 'closed') {
        throw new TransactionServiceError(
          ServiceErrorCode.ACCOUNT_CLOSED,
          'Cannot update transfer — destination account is deactivated',
          400
        );
      }
      destinationAccountForValidation = toAccount;
    } else if (validated.to_account_id === null) {
      destinationAccountForValidation = null;
    }

    const effectiveCurrency = validated.currency ?? existing.currency;
    if (!sourceAccountForValidation) {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_NOT_FOUND,
        'Source account not found',
        404
      );
    }
    if (effectiveCurrency !== sourceAccountForValidation.currency) {
      throw new TransactionServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Transaction currency must match source account currency',
        400
      );
    }

    const effectiveType = validated.type ?? existing.type;
    if (effectiveType === 'transfer') {
      if (!destinationAccountForValidation) {
        throw new TransactionServiceError(
          ServiceErrorCode.VALIDATION_ERROR,
          'Transfer requires destination account',
          400
        );
      }
      if (
        !existingIsExchange &&
        destinationAccountForValidation.currency !== sourceAccountForValidation.currency
      ) {
        throw new TransactionServiceError(
          ServiceErrorCode.VALIDATION_ERROR,
          'Transfer accounts must use the same currency',
          400
        );
      }
    }

    // Compute field-level diff
    const diffFields = [
      'type',
      'amount',
      'currency',
      'category_id',
      'account_id',
      'to_account_id',
      'description',
      'transaction_date',
    ] as const;

    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};

    // Cast to indexable record for bracket-access on known diff fields
    const existingRecord = existing as unknown as Record<string, unknown>;

    for (const field of diffFields) {
      if (validated[field] !== undefined) {
        const existingVal =
          field === 'transaction_date'
            ? this.toIsoString(existingRecord[field] as Date | number | string | null)
            : existingRecord[field];
        const newVal =
          field === 'transaction_date'
            ? this.toIsoString(validated[field] as Date | string | number)
            : validated[field];

        if (String(existingVal ?? '') !== String(newVal ?? '')) {
          oldValues[field] = existingVal ?? null;
          newValues[field] = newVal ?? null;
        }
      }
    }

    const updateData: Record<string, unknown> = {
      updated_at: new Date(),
    };

    if (userId) {
      updateData.updated_by_user_id = userId;
    }

    if (validated.type !== undefined) updateData.type = validated.type;
    if (validated.amount !== undefined) updateData.amount = validated.amount;
    if (validated.currency !== undefined) updateData.currency = validated.currency;
    if (validated.category_id !== undefined) updateData.category_id = validated.category_id;
    if (validated.account_id !== undefined) updateData.account_id = validated.account_id;
    if (validated.to_account_id !== undefined) updateData.to_account_id = validated.to_account_id;
    const leavesCard =
      (validated.to_account_id !== undefined &&
        validated.to_account_id !== existingRecord.to_account_id) ||
      (validated.type !== undefined && validated.type !== 'transfer');
    if (leavesCard) updateData.card_statement_date = null;
    if (validated.transaction_date !== undefined)
      updateData.transaction_date = validated.transaction_date;
    if (validated.description !== undefined) updateData.description = validated.description;

    runTransaction(this.db, (tx) => {
      tx.update(this.schema.transactions)
        .set(updateData)
        .where(
          and(
            eq(this.schema.transactions.id, id),
            eq(this.schema.transactions.workspace_id, workspaceId)
          )
        )
        .run();
      syncCardBalances(tx, workspaceId);
    });
    recordOutcome(() => {
      const type = validated.type ?? existing.type;
      return {
        entityType: type === 'transfer' ? 'transfer' : 'transaction',
        entityIds: [id],
        effects: {
          transaction_updated: true,
          ...(type === 'transfer' &&
            runTransaction(this.db, (tx) => transferBalanceEffects(tx, workspaceId, id))),
        },
      };
    });

    // Log audit event only if something actually changed (fire-and-forget)
    if (userId && Object.keys(oldValues).length > 0) {
      void logAuditEvent({
        workspaceId,
        userId,
        action: 'update',
        entityType: 'transaction',
        entityId: id,
        oldValue: oldValues,
        newValue: newValues,
      });
    }

    await this.invalidateWorkspaceCaches(workspaceId);

    return this.findById(id, workspaceId);
  }

  /**
   * Soft delete transaction
   */
  async delete(id: string, workspaceId: string, userId?: string): Promise<{ success: true }> {
    // Check if transaction exists
    const transaction = await this.findById(id, workspaceId);
    if (!transaction) {
      throw new TransactionServiceError(
        ServiceErrorCode.TRANSACTION_NOT_FOUND,
        'Transaction not found',
        404
      );
    }
    await assertOwnTransaction(transaction);
    await assertCategoriesAllowed([limitedCategory(transaction)]);

    const deleteData: { deleted_at: Date; updated_at: Date; deleted_by_user_id?: string } = {
      deleted_at: new Date(),
      updated_at: new Date(),
    };

    if (userId) {
      deleteData.deleted_by_user_id = userId;
    }

    const deleted = runTransaction(this.db, (tx) => {
      const [live] = this.liveRows(tx, workspaceId, [id]);
      if (!live) return false;
      tx.update(this.schema.transactions)
        .set(deleteData)
        .where(
          and(
            eq(this.schema.transactions.id, id),
            eq(this.schema.transactions.workspace_id, workspaceId)
          )
        )
        .run();
      if (live.type === 'transfer') {
        reviseTransferInTx(
          tx,
          workspaceId,
          live,
          null,
          transferNote(live, 'deleted'),
          deleteData.deleted_at
        );
      } else {
        syncCardBalances(tx, workspaceId);
      }
      return true;
    });
    recordOutcome(() => ({
      entityType: transaction.type === 'transfer' ? 'transfer' : 'transaction',
      entityIds: [id],
      effects: {
        transaction_deleted: deleted,
        ...(deleted &&
          transaction.type === 'transfer' &&
          runTransaction(this.db, (tx) => transferBalanceEffects(tx, workspaceId, id, 'deleted'))),
      },
    }));
    if (!deleted) return { success: true };

    // Log audit event for deletion with full snapshot (fire-and-forget)
    if (userId) {
      const txRecord = transaction as unknown as Record<string, unknown>;
      void logAuditEvent({
        workspaceId,
        userId,
        action: 'delete',
        entityType: 'transaction',
        entityId: id,
        oldValue: {
          type: txRecord.type,
          amount: txRecord.amount,
          currency: txRecord.currency,
          ...(isExchange(transaction) && {
            to_amount: transaction.to_amount,
            to_currency: transaction.to_currency,
          }),
          category_id: txRecord.category_id,
          account_id: txRecord.account_id,
          to_account_id: txRecord.to_account_id,
          description: txRecord.description,
          transaction_date: this.toIsoString(
            txRecord.transaction_date as Date | number | string | null
          ),
        },
      });
    }

    await this.invalidateWorkspaceCaches(workspaceId);

    return { success: true };
  }

  private assertBulkLimit(ids: string[]): void {
    if (ids.length > TransactionService.BULK_OPERATION_LIMIT) {
      throw new TransactionServiceError(
        ServiceErrorCode.BULK_LIMIT_EXCEEDED,
        `Bulk operations limited to ${TransactionService.BULK_OPERATION_LIMIT} items`,
        400
      );
    }
  }

  private liveRows(tx: DbTransaction, workspaceId: string, ids: string[]) {
    const t = this.schema.transactions;
    return tx
      .select({
        id: t.id,
        type: t.type,
        account_id: t.account_id,
        to_account_id: t.to_account_id,
        amount: t.amount,
        to_amount: t.to_amount,
        created_at: t.created_at,
      })
      .from(t)
      .where(and(inArray(t.id, ids), eq(t.workspace_id, workspaceId), isNull(t.deleted_at)))
      .all();
  }

  /** Live transactions among `ids`, keyed by id, with both accounts loaded. */
  private async loadBulkTargets(ids: string[], workspaceId: string) {
    const tx = this.schema.transactions;
    const rows = await this.db.query.transactions.findMany({
      where: and(
        inArray(tx.id, [...new Set(ids)]),
        eq(tx.workspace_id, workspaceId),
        isNull(tx.deleted_at)
      ),
      with: { account: true, toAccount: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * The checks update() runs on a transaction whose source account becomes
   * `source`. Returns the error message for a row that fails, or null.
   */
  private bulkUpdateRowError(
    row: { currency: string; type: string; to_amount: string | null },
    source: { currency: string } | null | undefined,
    destination: { currency: string } | null | undefined
  ): string | null {
    if (isExchange(row)) return TRANSFER_TERMS_MESSAGE;
    if (!source) return 'Source account not found';
    if (row.currency !== source.currency) {
      return 'Transaction currency must match source account currency';
    }
    if (row.type === 'transfer') {
      if (!destination) return 'Transfer requires destination account';
      if (destination.currency !== source.currency) {
        return 'Transfer accounts must use the same currency';
      }
    }
    return null;
  }

  /**
   * Set one field on many transactions with one UPDATE and one batched audit insert, in one
   * SQLite transaction. Rows that fail a check are reported per id and left untouched.
   */
  private async bulkSetField(
    ids: string[],
    workspaceId: string,
    userId: string,
    field: 'category_id' | 'account_id',
    value: string,
    rowError: (row: BulkTarget) => string | null
  ): Promise<BulkOperationResult> {
    const targets = await this.loadBulkTargets(ids, workspaceId);
    const result: BulkOperationResult = { updated: 0, failed: 0, errors: [] };
    const updateIds = new Set<string>();
    const auditRows: Array<typeof this.schema.auditLogs.$inferInsert> = [];

    for (const id of ids) {
      const row = targets.get(id);
      const error = row ? rowError(row) : 'Transaction not found';
      if (!row || error) {
        result.failed++;
        result.errors.push({ id, error: error ?? 'Transaction not found' });
        continue;
      }

      result.updated++;
      updateIds.add(id);
      if (String(row[field] ?? '') !== value) {
        auditRows.push({
          id: nanoid(),
          workspace_id: workspaceId,
          user_id: userId,
          action: 'update',
          entity_type: 'transaction',
          ...auditActorFields(),
          entity_id: id,
          old_value: JSON.stringify({ [field]: row[field] ?? null }),
          new_value: JSON.stringify({ [field]: value }),
        });
        // A repeated id sees the new value, as it did when each id was updated in turn.
        row[field] = value;
      }
    }

    if (updateIds.size > 0) {
      const tx = this.schema.transactions;
      runTransaction(this.db, (dbTx) => {
        dbTx
          .update(tx)
          .set({ [field]: value, updated_at: new Date(), updated_by_user_id: userId })
          .where(and(inArray(tx.id, [...updateIds]), eq(tx.workspace_id, workspaceId)))
          .run();
        if (auditRows.length > 0) dbTx.insert(this.schema.auditLogs).values(auditRows).run();
        syncCardBalances(dbTx, workspaceId);
      });
      await this.invalidateWorkspaceCaches(workspaceId);
    }

    this.recordBulkOutcome([...updateIds], result, 'updated');

    return result;
  }

  /**
   * Bulk update category for multiple transactions.
   * Validates the category once, then updates every valid row in one statement.
   */
  async bulkUpdateCategory(
    ids: string[],
    categoryId: string,
    workspaceId: string,
    userId: string
  ): Promise<BulkOperationResult> {
    this.assertBulkLimit(ids);
    await assertNoBulkWriteLimits({ changesExisting: true });

    const category = await this.categoryService.findById(categoryId, workspaceId);
    if (!category) {
      throw new TransactionServiceError(
        ServiceErrorCode.CATEGORY_NOT_FOUND,
        'Category not found',
        404
      );
    }
    if (!category.is_active) {
      throw new TransactionServiceError(
        ServiceErrorCode.CATEGORY_INACTIVE,
        'Category is inactive',
        400
      );
    }

    return this.bulkSetField(ids, workspaceId, userId, 'category_id', categoryId, (row) =>
      this.bulkUpdateRowError(row, row.account, row.toAccount)
    );
  }

  /**
   * Bulk update account for multiple transactions.
   * Validates the account once, then updates every valid row in one statement.
   */
  async bulkUpdateAccount(
    ids: string[],
    accountId: string,
    workspaceId: string,
    userId: string
  ): Promise<BulkOperationResult> {
    this.assertBulkLimit(ids);
    await assertNoBulkWriteLimits({ changesExisting: true });

    const account = await this.accountService.findByIdIncludingClosed(accountId, workspaceId);
    if (!account) {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_NOT_FOUND,
        'Account not found',
        404
      );
    }
    if (account.status === 'closed') {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'Cannot update transaction — account is deactivated',
        400
      );
    }

    const movedBalances = runTransaction(this.db, (tx) => balanceMovingTransferIds(tx, ids));
    return this.bulkSetField(ids, workspaceId, userId, 'account_id', accountId, (row) =>
      movedBalances.has(row.id)
        ? TRANSFER_TERMS_MESSAGE
        : this.bulkUpdateRowError(row, account, row.toAccount)
    );
  }

  /**
   * Bulk soft-delete multiple transactions with one UPDATE and one batched audit insert.
   */
  async bulkDelete(
    ids: string[],
    workspaceId: string,
    userId: string
  ): Promise<BulkOperationResult> {
    this.assertBulkLimit(ids);
    await assertNoBulkWriteLimits({ changesExisting: true });

    const targets = await this.loadBulkTargets(ids, workspaceId);
    const movedBalances = runTransaction(this.db, (tx) => balanceMovingTransferIds(tx, ids));
    const result: BulkOperationResult = { updated: 0, failed: 0, errors: [] };
    const auditRows: Array<typeof this.schema.auditLogs.$inferInsert> = [];

    for (const id of ids) {
      const row = targets.get(id);
      if (!row) {
        result.failed++;
        result.errors.push({ id, error: 'Transaction not found' });
        continue;
      }
      const refusal = movedBalances.has(id)
        ? runTransaction(this.db, (tx) => deletionRefusal(tx, workspaceId, row))
        : null;
      if (refusal) {
        result.failed++;
        result.errors.push({ id, error: refusal });
        continue;
      }
      // A repeated id is already deleted by the time it comes round again.
      targets.delete(id);
      result.updated++;
      auditRows.push({
        id: nanoid(),
        workspace_id: workspaceId,
        user_id: userId,
        action: 'delete',
        entity_type: 'transaction',
        ...auditActorFields(),
        entity_id: id,
        old_value: JSON.stringify({
          type: row.type,
          amount: row.amount,
          currency: row.currency,
          ...(isExchange(row) && { to_amount: row.to_amount, to_currency: row.to_currency }),
          category_id: row.category_id,
          account_id: row.account_id,
          to_account_id: row.to_account_id,
          description: row.description,
          transaction_date: this.toIsoString(row.transaction_date),
        }),
        new_value: null,
      });
    }

    if (auditRows.length > 0) {
      const tx = this.schema.transactions;
      const now = new Date();
      runTransaction(this.db, (dbTx) => {
        const live = this.liveRows(
          dbTx,
          workspaceId,
          auditRows.map((row) => row.entity_id!)
        );
        if (live.length === 0) return;
        const liveIds = new Set(live.map((row) => row.id));
        dbTx
          .update(tx)
          .set({ deleted_at: now, updated_at: now, deleted_by_user_id: userId })
          .where(and(inArray(tx.id, [...liveIds]), eq(tx.workspace_id, workspaceId)))
          .run();
        dbTx
          .insert(this.schema.auditLogs)
          .values(auditRows.filter((row) => liveIds.has(row.entity_id!)))
          .run();
        for (const row of live) {
          if (!movedBalances.has(row.id)) continue;
          reviseTransferInTx(dbTx, workspaceId, row, null, transferNote(row, 'deleted'), now);
        }
        syncCardBalances(dbTx, workspaceId);
      });
      await this.invalidateWorkspaceCaches(workspaceId);
    }

    this.recordBulkOutcome(
      auditRows.map((row) => row.entity_id!),
      result,
      'deleted'
    );
    return result;
  }

  private recordBulkOutcome(
    entityIds: string[],
    { updated, failed }: BulkOperationResult,
    change: 'updated' | 'deleted'
  ): void {
    recordOutcome(() => ({
      entityType: 'transaction',
      entityIds,
      effects: {
        [`transaction_${change}`]: updated > 0,
        rows_changed: updated,
        rows_failed: failed,
      },
    }));
  }

  /**
   * Get transaction count
   */
  async count(filters: Omit<TransactionFilters, 'limit' | 'offset'>, perf?: PerfCollector) {
    const conditions = this.buildFilterConditions(filters);

    return trackQuery('TransactionService.count', perf, async () => {
      const result = await (this.db as any)
        .select({ count: sql<number>`count(*)` })
        .from(this.schema.transactions)
        .where(and(...conditions));

      return result[0]?.count || 0;
    });
  }

  private parseAuditValue(value: string | null): Record<string, unknown> | null {
    if (!value) return null;

    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private resolveAuditReferences(
    payload: Record<string, unknown> | null,
    categoryNames: Map<string, string>,
    accountNames: Map<string, string>
  ): Record<string, unknown> | null {
    if (!payload) return null;

    const resolved: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(payload)) {
      if (typeof value !== 'string') {
        resolved[key] = value;
        continue;
      }

      if (key === 'category_id') {
        resolved[key] = categoryNames.get(value) ?? value;
        continue;
      }

      if (key === 'account_id' || key === 'to_account_id') {
        resolved[key] = accountNames.get(value) ?? value;
        continue;
      }

      resolved[key] = value;
    }

    return resolved;
  }

  /** Max rows per INSERT statement sized for the former D1 target's 100 bound-parameter limit (7 × 13 cols = 91 params) */
  private static readonly BULK_INSERT_CHUNK_SIZE = 7;

  /**
   * Bulk insert pre-validated transaction rows in chunked INSERT statements
   * wrapped in a single transaction for atomicity.
   * No validation, audit logging, or cache invalidation — caller handles those.
   */
  private async bulkInsert(
    validRows: TransactionInsertRow[]
  ): Promise<{ inserted: number } | { error: string }> {
    if (validRows.length === 0) return { inserted: 0 };

    try {
      runTransaction(this.db, (tx) => {
        for (
          let offset = 0;
          offset < validRows.length;
          offset += TransactionService.BULK_INSERT_CHUNK_SIZE
        ) {
          const chunk = validRows.slice(offset, offset + TransactionService.BULK_INSERT_CHUNK_SIZE);
          tx.insert(this.schema.transactions).values(chunk).run();
        }
        for (const workspaceId of new Set(validRows.map((row) => row.workspace_id))) {
          syncCardBalances(tx, workspaceId);
        }
      });
      return { inserted: validRows.length };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bulk insert failed';
      log.error('bulkInsert failed:', error);
      return { error: message };
    }
  }

  /**
   * Import transactions from CSV data.
   * Two-phase approach: validate all rows first, then bulk insert in chunked statements.
   */
  async importFromCSV(
    workspaceId: string,
    createdByUserId: string,
    rows: CSVRow[],
    columnMapping: Record<string, string>
  ): Promise<CSVImportResult> {
    await assertNoBulkWriteLimits({ changesExisting: false });
    const result: CSVImportResult = {
      imported: 0,
      skipped: 0,
      errors: [],
    };

    // --- Pre-load workspace data (2 queries) ---
    const [workspaceCategories, workspaceAccounts] = await Promise.all([
      this.categoryService.findAll(workspaceId),
      this.accountService.findAll(workspaceId, { includeInactive: true }),
    ]);

    const categoryMap = new Map<string, { id: string; is_active: boolean }>(
      workspaceCategories.map((c) => [c.name.toLowerCase(), { id: c.id, is_active: c.is_active }])
    );
    // Store full account object for status checks
    const accountMap = new Map(workspaceAccounts.map((a) => [a.name.toLowerCase(), a]));

    // --- Date-scoped duplicate detection (1 lightweight query) ---
    const csvDates = new Set<string>();
    for (const row of rows) {
      const mappedDate = columnMapping.date;
      const dateStr = mappedDate ? row[mappedDate] : row.date;
      if (dateStr) csvDates.add(dateStr);
    }

    const existingKeys = new Set<string>();
    if (csvDates.size > 0) {
      const parsedDates = [...csvDates].map((d) => new Date(d)).filter((d) => !isNaN(d.getTime()));

      if (parsedDates.length > 0) {
        const minDate = new Date(Math.min(...parsedDates.map((d) => d.getTime())));
        const maxDate = new Date(Math.max(...parsedDates.map((d) => d.getTime())));
        // Extend maxDate to end of day (UTC to avoid timezone boundary issues)
        maxDate.setUTCHours(23, 59, 59, 999);

        // Select only the fields needed for duplicate keys (no relations, no limit)
        const txTable = this.schema.transactions;
        const existing = await (this.db as any)
          .select({
            transaction_date: txTable.transaction_date,
            type: txTable.type,
            amount: txTable.amount,
            category_id: txTable.category_id,
            account_id: txTable.account_id,
          })
          .from(txTable)
          .where(
            and(
              eq(txTable.workspace_id, workspaceId),
              gte(txTable.transaction_date, minDate),
              lte(txTable.transaction_date, maxDate),
              sql`${txTable.deleted_at} IS NULL`
            )
          );

        for (const t of existing as Array<{
          transaction_date: Date | number | string;
          type: string;
          amount: string;
          category_id: string | null;
          account_id: string;
        }>) {
          const txDate = this.toIsoString(t.transaction_date);
          const dateKey = txDate ? txDate.split('T')[0] : '';
          // Manual entries keep the amount as typed ("50000.00"); imports store the normalized form.
          existingKeys.add(
            `${dateKey}-${t.type}-${normalizeAmount(String(t.amount))}-${t.category_id ?? ''}-${t.account_id}`
          );
        }
      }
    }

    // --- Phase 1: Validate all rows (no DB writes) ---
    const now = new Date();
    const todayIso = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    const validRows: TransactionInsertRow[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) {
        result.errors.push({ row: i + 1, message: 'Empty row' });
        continue;
      }

      // Map columns based on user's mapping
      const dateStr = columnMapping.date ? row[columnMapping.date] : row.date;
      const typeStr = columnMapping.type ? row[columnMapping.type] : row.type;
      const amountStr = columnMapping.amount ? row[columnMapping.amount] : row.amount;
      const currencyStr = columnMapping.currency ? row[columnMapping.currency] : row.currency;
      const categoryStr = columnMapping.category ? row[columnMapping.category] : row.category;
      const accountStr = columnMapping.account ? row[columnMapping.account] : row.account;
      const descriptionStr = columnMapping.description
        ? row[columnMapping.description]
        : row.description;
      const toAccountStr = columnMapping.to_account ? row[columnMapping.to_account] : undefined;

      // Validate date
      const transactionDate = new Date(dateStr ?? '');
      if (isNaN(transactionDate.getTime())) {
        result.errors.push({ row: i + 1, message: 'Invalid date format' });
        continue;
      }
      if (transactionDate.toISOString().slice(0, 10) > todayIso) {
        result.errors.push({
          row: i + 1,
          message: 'Transaction date cannot be in the future',
        });
        continue;
      }

      // Validate type
      if (typeStr !== 'expense' && typeStr !== 'income' && typeStr !== 'transfer') {
        result.errors.push({
          row: i + 1,
          message: 'Invalid type (must be expense, income, or transfer)',
        });
        continue;
      }

      const trimmedAmount = (amountStr ?? '').trim();
      if (!isValidAmount(trimmedAmount)) {
        result.errors.push({
          row: i + 1,
          message: `Invalid amount "${trimmedAmount}": ${positiveAmountMessage()}`,
        });
        continue;
      }

      // Validate currency
      if (!currencyStr || !isValidCurrency(currencyStr)) {
        result.errors.push({ row: i + 1, message: 'Invalid currency code' });
        continue;
      }

      // Validate description length
      const description = descriptionStr ?? '';
      if (description.length > 500) {
        result.errors.push({
          row: i + 1,
          message: 'Description must not exceed 500 characters',
        });
        continue;
      }

      // Look up category (required for non-transfer)
      let categoryId: string | null = null;
      if (typeStr !== 'transfer') {
        const category = categoryMap.get((categoryStr ?? '').toLowerCase().trim());
        if (!category) {
          result.errors.push({ row: i + 1, message: `Category not found: ${categoryStr}` });
          continue;
        }
        if (!category.is_active) {
          result.errors.push({ row: i + 1, message: `Category is inactive: ${categoryStr}` });
          continue;
        }
        categoryId = category.id;
      }

      // Look up source account
      const account = accountMap.get((accountStr ?? '').toLowerCase().trim());
      if (!account) {
        result.errors.push({ row: i + 1, message: `Account not found: ${accountStr}` });
        continue;
      }
      if (account.status === 'closed') {
        result.errors.push({
          row: i + 1,
          message: `Account is deactivated: ${accountStr}`,
        });
        continue;
      }
      if (currencyStr !== account.currency) {
        result.errors.push({
          row: i + 1,
          message: 'Transaction currency must match source account currency',
        });
        continue;
      }

      // Validate destination account for transfers
      let toAccountId: string | null = null;
      if (typeStr === 'transfer') {
        if (!toAccountStr) {
          result.errors.push({
            row: i + 1,
            message: 'Destination account is required for transfers',
          });
          continue;
        }
        const toAccount = accountMap.get(toAccountStr.toLowerCase().trim());
        if (!toAccount) {
          result.errors.push({
            row: i + 1,
            message: `Destination account not found: ${toAccountStr}`,
          });
          continue;
        }
        if (toAccount.status === 'closed') {
          result.errors.push({
            row: i + 1,
            message: `Destination account is deactivated: ${toAccountStr}`,
          });
          continue;
        }
        if (toAccount.currency !== account.currency) {
          result.errors.push({ row: i + 1, message: EXCHANGE_IMPORT_MESSAGE });
          continue;
        }
        toAccountId = toAccount.id;
      }

      // Check for duplicates
      const normalizedAmount = normalizeAmount(trimmedAmount);
      const duplicateKey = `${transactionDate.toISOString().split('T')[0]}-${typeStr}-${normalizedAmount}-${categoryId ?? ''}-${account.id}`;
      if (existingKeys.has(duplicateKey)) {
        result.skipped++;
        continue;
      }
      // Prevent intra-file duplicates
      existingKeys.add(duplicateKey);

      validRows.push({
        id: nanoid(),
        workspace_id: workspaceId,
        created_by_user_id: createdByUserId,
        type: typeStr,
        amount: normalizedAmount,
        currency: currencyStr,
        category_id: categoryId,
        account_id: account.id,
        to_account_id: toAccountId,
        transaction_date: transactionDate,
        description,
        created_at: now,
        updated_at: now,
      });
    }

    // --- Phase 2: Bulk insert valid rows in chunked statements ---
    if (validRows.length > 0) {
      const insertResult = await this.bulkInsert(validRows);

      if ('error' in insertResult) {
        result.errors.push({ row: 0, message: `Bulk insert failed: ${insertResult.error}` });
        return result;
      }

      result.imported = insertResult.inserted;
    }

    // --- Post-insert: Single audit log + single cache invalidation ---
    if (result.imported > 0) {
      void logAuditEvent({
        workspaceId,
        userId: createdByUserId,
        action: 'create',
        entityType: 'transaction',
        newValue: {
          action: 'csv_import',
          imported: result.imported,
          skipped: result.skipped,
          errors: result.errors.length,
          total: rows.length,
        },
      });

      await this.invalidateWorkspaceCaches(workspaceId);
    }

    return result;
  }

  /**
   * Export transactions to CSV format
   */
  async exportToCSV(filters: TransactionFilters): Promise<{ csv: string; count: number }> {
    // Bypasses the findAll cache too: a full export should not sit in it for 30 minutes.
    const allTransactions = await this.fetchTransactionsFromDb(filters, { paginate: false });

    // CSV header
    const headers = [
      'date',
      'type',
      'amount',
      'currency',
      'category',
      'account',
      'description',
      'to_account',
      'to_amount',
      'to_currency',
    ];

    // Build CSV rows
    const csvRows = allTransactions.map((t: any) => [
      t.transaction_date.toISOString().split('T')[0], // YYYY-MM-DD
      t.type,
      t.amount,
      t.currency,
      t.category?.name || '',
      t.account.name,
      t.description || '',
      t.toAccount?.name || '',
      t.to_amount || '',
      t.to_currency || '',
    ]);

    // Combine header and rows
    const allRows = [headers, ...csvRows];

    const csv = allRows
      .map((row: any[]) =>
        row
          .map((cell: any) => {
            // Escape quotes and wrap in quotes if contains comma or quote
            const cellStr = sanitizeCellForCsv(cell);
            if (/[",\r\n]/.test(cellStr)) {
              return `"${cellStr.replace(/"/g, '""')}"`;
            }
            return cellStr;
          })
          .join(',')
      )
      .join('\n');
    return { csv, count: allTransactions.length };
  }

  /**
   * Get transactions for a specific account, with monthly totals.
   */
  async getTransactionsByAccount(
    accountId: string,
    workspaceId: string,
    year: number,
    month: number
  ): Promise<{
    transactions: Transaction[];
    summary: {
      totalIncome: string;
      totalExpenses: string;
      totalTransfersIn: string;
      totalTransfersOut: string;
    };
  }> {
    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0, 23, 59, 59, 999);

    const txTable = this.schema.transactions;

    // Get all transactions where this account is source or destination
    const transactions = await (this.db as any)
      .select()
      .from(txTable)
      .where(
        and(
          eq(txTable.workspace_id, workspaceId),
          sql`${txTable.deleted_at} IS NULL`,
          gte(txTable.transaction_date, startOfMonth),
          lte(txTable.transaction_date, endOfMonth),
          sql`(${txTable.account_id} = ${accountId} OR ${txTable.to_account_id} = ${accountId})`
        )
      )
      .orderBy(desc(txTable.transaction_date));

    // Calculate monthly summaries using decimal arithmetic
    let totalIncome = '0';
    let totalExpenses = '0';
    let totalTransfersIn = '0';
    let totalTransfersOut = '0';

    for (const tx of transactions) {
      const amount = tx.amount || '0';
      if (tx.type === 'income' && tx.account_id === accountId) {
        totalIncome = decimalAdd(totalIncome, amount);
      } else if (tx.type === 'expense' && tx.account_id === accountId) {
        totalExpenses = decimalAdd(totalExpenses, amount);
      } else if (tx.type === 'transfer') {
        if (tx.account_id === accountId) {
          totalTransfersOut = decimalAdd(totalTransfersOut, amount);
        }
        if (tx.to_account_id === accountId) {
          totalTransfersIn = decimalAdd(totalTransfersIn, receivedAmount(tx));
        }
      }
    }

    return {
      transactions,
      summary: {
        totalIncome,
        totalExpenses,
        totalTransfersIn,
        totalTransfersOut,
      },
    };
  }

  /**
   * Get audit history for a transaction
   * Returns create + last N edits + delete event (if exists)
   */
  async getHistory(
    transactionId: string,
    workspaceId: string,
    showAll = false
  ): Promise<TransactionHistoryResponse> {
    const results = await this.db.query.auditLogs.findMany({
      where: and(
        eq(this.schema.auditLogs.entity_type, 'transaction'),
        eq(this.schema.auditLogs.entity_id, transactionId),
        eq(this.schema.auditLogs.workspace_id, workspaceId)
      ),
      with: {
        user: {
          columns: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [asc(this.schema.auditLogs.created_at)],
    });

    const categoryNames = new Map<string, string>();
    const accountNames = new Map<string, string>();

    interface AuditLogRow {
      id: string;
      action: string;
      user_id: string;
      old_value: string | null;
      new_value: string | null;
      created_at: Date | number | string;
      user?: { id: string; name: string } | null;
    }

    const categoryIds = new Set<string>();
    const accountIds = new Set<string>();

    for (const row of results as AuditLogRow[]) {
      const oldPayload = this.parseAuditValue(row.old_value);
      const newPayload = this.parseAuditValue(row.new_value);

      for (const payload of [oldPayload, newPayload]) {
        if (!payload) continue;
        const categoryId = payload.category_id;
        const accountId = payload.account_id;
        const toAccountId = payload.to_account_id;

        if (typeof categoryId === 'string' && categoryId.length > 0) {
          categoryIds.add(categoryId);
        }
        if (typeof accountId === 'string' && accountId.length > 0) {
          accountIds.add(accountId);
        }
        if (typeof toAccountId === 'string' && toAccountId.length > 0) {
          accountIds.add(toAccountId);
        }
      }
    }

    const [categories, accounts] = await Promise.all([
      categoryIds.size === 0
        ? Promise.resolve([])
        : this.db.query.categories.findMany({
            where: and(
              eq(this.schema.categories.workspace_id, workspaceId),
              inArray(this.schema.categories.id, Array.from(categoryIds))
            ),
            columns: {
              id: true,
              name: true,
            },
          }),
      accountIds.size === 0
        ? Promise.resolve([])
        : this.db.query.accounts.findMany({
            where: and(
              eq(this.schema.accounts.workspace_id, workspaceId),
              inArray(this.schema.accounts.id, Array.from(accountIds))
            ),
            columns: {
              id: true,
              name: true,
            },
          }),
    ]);

    for (const category of categories as Array<{ id: string; name: string }>) {
      categoryNames.set(category.id, category.name);
    }
    for (const account of accounts as Array<{ id: string; name: string }>) {
      accountNames.set(account.id, account.name);
    }

    // Separate into create, updates, and delete
    const createEvent = (results as AuditLogRow[]).find((r) => r.action === 'create');
    const deleteEvent = (results as AuditLogRow[]).find((r) => r.action === 'delete');
    const updateEvents = (results as AuditLogRow[]).filter((r) => r.action === 'update');

    const totalEdits = updateEvents.length;

    // Cap edits to last 5 unless showAll
    const displayedEdits = showAll ? updateEvents : updateEvents.slice(-5);

    // Combine in chronological order
    const history = [
      ...(createEvent ? [createEvent] : []),
      ...displayedEdits,
      ...(deleteEvent ? [deleteEvent] : []),
    ].map((entry: AuditLogRow) => ({
      id: entry.id,
      action: entry.action as 'create' | 'update' | 'delete',
      userName: entry.user?.name || 'Unknown',
      userId: entry.user_id,
      createdAt: this.toIsoString(entry.created_at) || '',
      oldValue: this.resolveAuditReferences(
        this.parseAuditValue(entry.old_value),
        categoryNames,
        accountNames
      ),
      newValue: this.resolveAuditReferences(
        this.parseAuditValue(entry.new_value),
        categoryNames,
        accountNames
      ),
    }));

    return {
      history,
      totalEdits,
      showingEdits: displayedEdits.length,
    };
  }

  /**
   * Get category usage counts for a specific user over a recent time window.
   * Used to sort category chips by frequency in the quick-capture form.
   *
   * @param workspaceId - Workspace to query
   * @param userId - User whose transactions to count
   * @param daysBack - Number of days to look back (default 90)
   * @returns Array of {category_id, count} ordered by count DESC
   */
  async getCategoryUsageCounts(
    workspaceId: string,
    userId: string,
    daysBack = 90
  ): Promise<Array<{ category_id: string; count: number }>> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);

    // IDatabase interface doesn't cover full Drizzle select().from().where().groupBy().orderBy() chain
    const db = this.db as any;
    const results = await db
      .select({
        category_id: this.schema.transactions.category_id,
        count: sql<number>`count(*)`,
      })
      .from(this.schema.transactions)
      .where(
        and(
          eq(this.schema.transactions.workspace_id, workspaceId),
          eq(this.schema.transactions.created_by_user_id, userId),
          gte(this.schema.transactions.transaction_date, cutoffDate),
          sql`${this.schema.transactions.deleted_at} IS NULL`,
          sql`${this.schema.transactions.category_id} IS NOT NULL`
        )
      )
      .groupBy(this.schema.transactions.category_id)
      .orderBy(sql`count(*) DESC`);

    return results as Array<{ category_id: string; count: number }>;
  }

  /**
   * Get set of transaction IDs that have audit log entries beyond initial creation.
   * Only matches 'update' and 'delete' actions — the initial 'create' entry
   * is not meaningful history worth surfacing to the user.
   */
  async getTransactionIdsWithHistory(
    workspaceId: string,
    transactionIds: string[]
  ): Promise<Set<string>> {
    if (transactionIds.length === 0) return new Set();

    // IDatabase interface doesn't cover selectDistinct
    const results = await (this.db as any)
      .selectDistinct({ entity_id: this.schema.auditLogs.entity_id })
      .from(this.schema.auditLogs)
      .where(
        and(
          eq(this.schema.auditLogs.entity_type, 'transaction'),
          eq(this.schema.auditLogs.workspace_id, workspaceId),
          inArray(this.schema.auditLogs.entity_id, transactionIds),
          inArray(this.schema.auditLogs.action, ['update', 'delete'])
        )
      );

    return new Set(results.map((r: { entity_id: string }) => r.entity_id));
  }
}
