import {
  type DbTransaction,
  type IDatabase,
  getActiveSchema,
  runTransaction,
  accounts as accountsTable,
  transactions as transactionsTable,
} from '@/db';
import { eq, and, sql, inArray, isNull, lt, or } from 'drizzle-orm';
import { sumAmount } from './base/money-sql';
import { nanoid } from 'nanoid';
import { AccountServiceError, ServiceError, ServiceErrorCode } from './service-errors';
import { safeParse } from 'valibot';
import { logAuditEvent } from '@/lib/audit-log';
import { classificationReviewKey } from '@/lib/fire/classification-review-key';
import { FireSettingsService } from './fire-settings.service';
import { isValidAmount, normalizeAmount, positiveAmountMessage } from '@/lib/validation/amount';
import { createTransactionSchema } from '@/lib/validation/transactions';
import type { AccountType, Currency } from '@/lib/types/account';
import { deriveAccountClass } from '@/lib/types/account';
import { WorkspaceMetaService } from './workspace-meta.service';
import {
  cardBalancesOnDay,
  forgetNotInOpening,
  isBalanceEntry,
  syncCardBalances,
} from './card-balance.service';
import {
  assertRetryMatches,
  isSameAmount,
  retryableTransactionId,
  type RetryIdentity,
} from './retry-safe-save';
import {
  applyTransferInTx,
  matchesSavedChoice,
  recordedBalanceDays,
  settleRecordedBalances,
  transferBalanceEffects,
  type TransferSide,
} from './transfer-balances';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import { decimalCompare } from '@/lib/utils/decimal';
import { isStatementDate } from '@/lib/finance/card-cycles';
import { addMonths, lastDayOfMonth } from '@/lib/finance/months';
import { getStartOfMonthInTimeZone } from '@/lib/utils/date';
import { CARD_TERMS_PAIR_MESSAGE } from '@/lib/validation/card-terms';
import { CacheKeys, CacheTags, hashFilters, invalidateTags } from '@/lib/cache';
import { cacheOrFetch } from '@/lib/cache/cache-or-fetch';
import { recordOutcome } from '@/lib/events';
import { createLogger } from '@/lib/logger';
import { assertCategoriesAllowed } from '@/lib/token-write-limits';

const log = createLogger('account');

export interface PreparedAccount {
  account: typeof accountsTable.$inferInsert;
  history: { id: string; account_id: string; balance: string; recorded_at: Date };
}

interface CardTermsColumns {
  statement_day: number | null;
  due_day: number | null;
  card_bills_from: string | null;
}

function cardTermsFor(
  type: AccountType,
  statementDay: number | null | undefined,
  dueDay: number | null | undefined,
  billsFrom: string | null,
  todayIso: string
): CardTermsColumns {
  const statement = type === 'credit_card' ? (statementDay ?? null) : null;
  const due = type === 'credit_card' ? (dueDay ?? null) : null;
  if ((statement === null) !== (due === null)) {
    throw new AccountServiceError(ServiceErrorCode.VALIDATION_ERROR, CARD_TERMS_PAIR_MESSAGE, 400);
  }
  if (statement === null) return { statement_day: null, due_day: null, card_bills_from: null };
  return { statement_day: statement, due_day: due, card_bills_from: billsFrom ?? todayIso };
}

function cardOpeningPoint(balance: string, asOf: string) {
  return { balance, initial_balance: balance, card_balance_as_of: asOf };
}

function assertPayableStatement(
  card: Pick<AccountRow, 'type' | 'statement_day' | 'due_day'>,
  statementDate: string,
  transferDate: Date
): string {
  const terms =
    card.type === 'credit_card' && card.statement_day && card.due_day
      ? { statementDay: card.statement_day, dueDay: card.due_day }
      : null;
  if (!terms) {
    throw new AccountServiceError(
      ServiceErrorCode.VALIDATION_ERROR,
      'Only a credit card with a statement day and due day has bills to pay',
      400
    );
  }
  if (
    !isStatementDate(statementDate, terms) ||
    statementDate >= transferDate.toISOString().slice(0, 10)
  ) {
    throw new AccountServiceError(
      ServiceErrorCode.VALIDATION_ERROR,
      'The bill must be a closed statement of this card',
      400
    );
  }
  return statementDate;
}

/** Inferred row type for an account record */
export type AccountRow = typeof accountsTable.$inferSelect;

export type AccountListFilters = {
  type?: AccountType;
  category_id?: string;
  category_ids?: string[];
  currency?: Currency;
  currencies?: Currency[];
  owner_user_id?: string;
};

export interface TransferRecordInput {
  createdByUserId: string;
  description?: string;
  transactionDate?: Date;
  cardStatementDate?: string;
  toAmount?: string;
  alreadyIncludedIn?: readonly TransferSide[];
  asksAboutSameDay?: boolean;
}

export interface ExchangeTerms {
  toAmount: string;
  toCurrency: string;
}

export function exchangeTermsFor(
  from: Pick<AccountRow, 'currency'>,
  to: Pick<AccountRow, 'currency'>,
  record: Pick<TransferRecordInput, 'toAmount'>
): ExchangeTerms | null {
  if (from.currency === to.currency) {
    if (record.toAmount !== undefined) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Amount received applies only between accounts in different currencies',
        400
      );
    }
    return null;
  }
  if (record.toAmount === undefined) {
    throw new AccountServiceError(
      ServiceErrorCode.VALIDATION_ERROR,
      `Enter the amount received in ${to.currency}`,
      400
    );
  }
  return {
    toAmount: normalizeAmount(record.toAmount),
    toCurrency: to.currency,
  };
}

type TransactionRow = typeof transactionsTable.$inferSelect;

function isSameTransfer(
  saved: TransactionRow,
  fromId: string,
  toId: string,
  amount: string,
  record: TransferRecordInput
): boolean {
  return (
    saved.type === 'transfer' &&
    saved.account_id === fromId &&
    saved.to_account_id === toId &&
    isSameAmount(saved.amount, amount) &&
    isSameAmount(saved.to_amount, record.toAmount) &&
    (saved.description ?? '') === (record.description ?? '') &&
    saved.card_statement_date === (record.cardStatementDate ?? null) &&
    (!record.transactionDate ||
      saved.transaction_date.getTime() === record.transactionDate.getTime())
  );
}

export interface TransferResult {
  fromAccount: AccountRow;
  toAccount: AccountRow;
  transactionId: string;
}

export interface CreateAccountInput {
  workspace_id: string;
  created_by_user_id: string;
  name: string;
  type: AccountType;
  category_id?: string | null;
  balance: string;
  currency: Currency;
  credit_limit?: string | null;
  statement_day?: number | null;
  due_day?: number | null;
  is_cash_account?: boolean;
  /**
   * When the opening balance was true. Dates the first history entry and
   * last_updated; created_at stays the real creation time. Defaults to now.
   */
  opened_at?: Date;
}

export interface UpdateAccountInput {
  name?: string;
  type?: AccountType;
  category_id?: string | null;
  balance?: string;
  currency?: Currency;
  credit_limit?: string | null;
  statement_day?: number | null;
  due_day?: number | null;
  is_cash_account?: boolean;
}

export interface UpdateAccountBalanceInput {
  balance: string;
  notes?: string;
  recorded_at?: Date;
}

export class AccountService {
  private get schema() {
    return getActiveSchema();
  }

  private workspaceMetaService: WorkspaceMetaService;

  private chunkIds(ids: string[], size = 500): string[][] {
    if (ids.length === 0) return [];

    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += size) {
      chunks.push(ids.slice(i, i + size));
    }

    return chunks;
  }

  private async attachHistoryToAccounts<T extends { id: string }>(
    allAccounts: T[],
    perf?: PerfCollector,
    phasePrefix = 'AccountService.findAllWithHistory'
  ): Promise<Array<T & { history: Array<{ date: Date; amount: number }> }>> {
    perf?.recordPhase(`${phasePrefix}.accountCount`, allAccounts.length);

    if (allAccounts.length === 0) {
      return [];
    }

    const accountIds = allAccounts.map((account) => account.id);
    const idChunks = this.chunkIds(accountIds, 500);
    perf?.recordPhase(`${phasePrefix}.chunkCount`, idChunks.length);
    const historyResults = await Promise.all(
      idChunks.map((chunk) =>
        this.db.query.accountHistory.findMany({
          where: inArray(this.schema.accountHistory.account_id, chunk),
          orderBy: (accountHistory: any, { asc }: any) => [asc(accountHistory.recorded_at)],
        })
      )
    );
    const allHistory = historyResults.flat();
    allHistory.sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime());
    perf?.recordPhase(`${phasePrefix}.historyRowsFetched`, allHistory.length);

    const historyMap = new Map<string, Array<{ date: Date; amount: number }>>();
    for (const historyRow of allHistory) {
      if (!historyMap.has(historyRow.account_id)) {
        historyMap.set(historyRow.account_id, []);
      }
      historyMap.get(historyRow.account_id)!.push({
        date: historyRow.recorded_at,
        amount: parseFloat(historyRow.balance),
      });
    }

    return allAccounts.map((account) => ({
      ...account,
      history: historyMap.get(account.id) || [],
    }));
  }

  /**
   * Create a new AccountService with database injection
   * @param db - Database instance (injected for testability)
   */
  constructor(private db: IDatabase) {
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  private async assertWorkspaceCurrencyAllowed(workspaceId: string, currency: Currency) {
    const { primary, secondary } =
      await this.workspaceMetaService.getWorkspaceCurrencies(workspaceId);
    const allowedCurrencies = [primary, ...(secondary ? [secondary] : [])];

    if (!allowedCurrencies.includes(currency)) {
      throw new AccountServiceError(
        ServiceErrorCode.INVALID_META_VALUE,
        `Currency '${currency}' is not configured for this workspace. Allowed: ${allowedCurrencies.join(', ')}`,
        400
      );
    }
  }

  async create(input: CreateAccountInput) {
    const prepared = await this.prepareCreate(input);
    const account = runTransaction(this.db, (tx) => this.insertPrepared(tx, prepared));
    await invalidateTags([CacheTags.workspace(input.workspace_id)]);
    return account;
  }

  async prepareCreate(input: CreateAccountInput): Promise<PreparedAccount> {
    await this.assertWorkspaceCurrencyAllowed(input.workspace_id, input.currency);

    const id = nanoid();
    const now = new Date();
    const openedAt = input.opened_at ?? now;
    const cardTerms = cardTermsFor(
      input.type,
      input.statement_day,
      input.due_day,
      null,
      await this.workspaceMetaService.getWorkspaceToday(input.workspace_id)
    );
    const cardOpening =
      input.type === 'credit_card' && decimalCompare(input.balance, '0') !== 0
        ? {
            card_balance_as_of: await this.workspaceMetaService.getWorkspaceToday(
              input.workspace_id,
              openedAt
            ),
          }
        : {};

    return {
      account: {
        id,
        workspace_id: input.workspace_id,
        created_by_user_id: input.created_by_user_id,
        name: input.name,
        type: input.type,
        account_class: deriveAccountClass(input.type),
        category_id: input.category_id ?? null,
        balance: input.balance,
        initial_balance: input.balance,
        currency: input.currency,
        ...cardTerms,
        ...cardOpening,
        last_updated: openedAt,
        created_at: now,
        updated_at: now,
      },
      history: { id: nanoid(), account_id: id, balance: input.balance, recorded_at: openedAt },
    };
  }

  insertPrepared(tx: DbTransaction, prepared: PreparedAccount) {
    const account = tx.insert(this.schema.accounts).values(prepared.account).returning().get();
    tx.insert(this.schema.accountHistory).values(prepared.history).run();
    return account;
  }

  /**
   * Find active account by ID
   */
  async findById(id: string, workspaceId: string) {
    const result = await this.db.query.accounts.findFirst({
      where: and(
        eq(this.schema.accounts.id, id),
        eq(this.schema.accounts.workspace_id, workspaceId),
        sql`${this.schema.accounts.deleted_at} IS NULL`,
        eq(this.schema.accounts.status, 'active')
      ),
    });

    return result;
  }

  /**
   * Find all accounts for a workspace
   */
  async findAll(
    workspaceId: string,
    filters?: AccountListFilters & { includeInactive?: boolean },
    perf?: PerfCollector
  ) {
    const filtersHashValue = hashFilters(filters || {});
    const cacheKey = CacheKeys.accounts(workspaceId, filtersHashValue);

    const conditions = [
      eq(this.schema.accounts.workspace_id, workspaceId),
      sql`${this.schema.accounts.deleted_at} IS NULL`,
    ];

    // Default behavior: active accounts only.
    if (!filters?.includeInactive) {
      conditions.push(eq(this.schema.accounts.status, 'active'));
    }

    if (filters?.type) {
      conditions.push(eq(this.schema.accounts.type, filters.type));
    }

    if (filters?.category_id) {
      conditions.push(eq(this.schema.accounts.category_id, filters.category_id));
    }

    if (filters?.currency) {
      conditions.push(eq(this.schema.accounts.currency, filters.currency));
    }

    if (filters?.category_ids?.length) {
      conditions.push(inArray(this.schema.accounts.category_id, filters.category_ids));
    }

    if (filters?.currencies?.length) {
      conditions.push(inArray(this.schema.accounts.currency, filters.currencies));
    }

    if (filters?.owner_user_id) {
      conditions.push(eq(this.schema.accounts.created_by_user_id, filters.owner_user_id));
    }

    return cacheOrFetch(
      cacheKey,
      { ttl: 3600, tags: [CacheTags.workspace(workspaceId)] },
      () =>
        trackQuery('AccountService.findAll', perf, () =>
          this.db.query.accounts.findMany({
            where: and(...conditions),
            orderBy: (_accounts: any, { asc }: any) => [asc(this.schema.accounts.name)],
          })
        ),
      perf
    );
  }

  async findAllForEntry(workspaceId: string, perf?: PerfCollector) {
    const live = await this.findAll(workspaceId, undefined, perf);
    const timeZone = await this.workspaceMetaService.getTimezone(workspaceId);
    const recordedOn = await trackQuery('AccountService.findAllForEntry', perf, async () =>
      runTransaction(this.db, (tx) =>
        recordedBalanceDays(
          tx,
          workspaceId,
          live.map((account) => account.id),
          timeZone
        )
      )
    );
    return live.map((account) => ({
      ...account,
      balance_recorded_on: recordedOn.get(account.id) ?? null,
    }));
  }

  /**
   * Update account details
   */
  async update(id: string, workspaceId: string, input: UpdateAccountInput) {
    const currentAccount = await this.findByIdIncludingClosed(id, workspaceId);
    if (!currentAccount) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    if (currentAccount.status === 'closed') {
      throw new AccountServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'Cannot update account — account is deactivated',
        400
      );
    }

    // Currency lock: amounts already recorded in the old currency would be misread. Every
    // account starts with 1 history record (initial balance), so history counts above 1.
    // Deleted transactions can't be restored, so only live ones lock the currency.
    if (input.currency !== undefined && input.currency !== currentAccount.currency) {
      await this.assertWorkspaceCurrencyAllowed(workspaceId, input.currency);

      const tx = this.schema.transactions;
      const [historyCount, liveTransaction] = await Promise.all([
        (this.db as any)
          .select({ count: sql<number>`count(*)` })
          .from(this.schema.accountHistory)
          .where(eq(this.schema.accountHistory.account_id, id)),
        this.db.query.transactions.findFirst({
          columns: { id: true },
          where: and(
            eq(tx.workspace_id, workspaceId),
            or(eq(tx.account_id, id), eq(tx.to_account_id, id)),
            isNull(tx.deleted_at)
          ),
        }),
      ]);

      if (historyCount[0]?.count > 1 || liveTransaction) {
        throw new AccountServiceError(
          ServiceErrorCode.CURRENCY_LOCKED,
          'Cannot change currency — account has transaction history',
          400
        );
      }
    }

    const updateData: Record<string, any> = {
      updated_at: new Date(),
    };

    if (input.name !== undefined) updateData.name = input.name;
    if (input.type !== undefined) {
      updateData.type = input.type;
      updateData.account_class = deriveAccountClass(input.type);
    }
    const nextType = input.type ?? currentAccount.type;
    if (
      input.statement_day !== undefined ||
      input.due_day !== undefined ||
      nextType !== 'credit_card'
    ) {
      Object.assign(
        updateData,
        cardTermsFor(
          nextType,
          input.statement_day !== undefined ? input.statement_day : currentAccount.statement_day,
          input.due_day !== undefined ? input.due_day : currentAccount.due_day,
          currentAccount.card_bills_from,
          await this.workspaceMetaService.getWorkspaceToday(workspaceId)
        )
      );
    }
    if (input.category_id !== undefined) updateData.category_id = input.category_id;
    if (input.currency !== undefined) updateData.currency = input.currency;

    // If balance is updated, also update last_updated timestamp
    if (input.balance !== undefined) {
      updateData.balance = input.balance;
      updateData.last_updated = new Date();
    }
    const becomesCard = nextType === 'credit_card' && currentAccount.type !== 'credit_card';
    if (nextType !== 'credit_card') {
      updateData.card_balance_as_of = null;
    } else if (becomesCard || input.balance !== undefined) {
      Object.assign(
        updateData,
        cardOpeningPoint(
          input.balance ?? currentAccount.balance,
          await this.workspaceMetaService.getWorkspaceToday(workspaceId)
        )
      );
    }

    runTransaction(this.db, (tx) => {
      tx.update(this.schema.accounts)
        .set(updateData)
        .where(
          and(eq(this.schema.accounts.id, id), eq(this.schema.accounts.workspace_id, workspaceId))
        )
        .run();
      if (updateData.initial_balance !== undefined) forgetNotInOpening(tx, id);
      if (nextType === 'credit_card') syncCardBalances(tx, workspaceId);
      else if (input.balance !== undefined) {
        tx.insert(this.schema.accountHistory)
          .values({
            id: nanoid(),
            account_id: id,
            balance: input.balance,
            recorded_at: updateData.last_updated,
          })
          .run();
      }
    });

    await invalidateTags([CacheTags.workspace(workspaceId)]);

    if (input.type !== undefined && input.type !== 'other') {
      // The reclassification is saved; a stale review only means the row stays off the check
      await new FireSettingsService(this.db)
        .forgetClassificationReview(workspaceId, classificationReviewKey('account', id))
        .catch((error: unknown) => {
          log.warn('could not drop the classification review', { workspaceId, id, error });
        });
    }

    return this.findByIdIncludingClosed(id, workspaceId);
  }

  /**
   * Update account balance and create history entry
   *
   * Note: Using sequential operations instead of transaction because
   * SQLite with Drizzle doesn't support async transaction callbacks.
   * Includes compensating transaction on failure to maintain data integrity.
   */
  async updateBalance(id: string, workspaceId: string, input: UpdateAccountBalanceInput) {
    const now = new Date();

    // Get current balance for potential rollback
    const currentAccount = await this.findByIdIncludingClosed(id, workspaceId);
    if (!currentAccount) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }

    if (currentAccount.status === 'closed') {
      throw new AccountServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'This account is closed. Reopen it to update its balance.',
        400
      );
    }

    if (currentAccount.type === 'credit_card') {
      const recordedAt = input.recorded_at ?? now;
      const openingPoint = cardOpeningPoint(
        input.balance,
        await this.workspaceMetaService.getWorkspaceToday(workspaceId, recordedAt)
      );
      runTransaction(this.db, (tx) => {
        tx.update(this.schema.accounts)
          .set({ ...openingPoint, last_updated: recordedAt, updated_at: now })
          .where(
            and(eq(this.schema.accounts.id, id), eq(this.schema.accounts.workspace_id, workspaceId))
          )
          .run();
        tx.insert(this.schema.accountHistory)
          .values({
            id: nanoid(),
            account_id: id,
            balance: input.balance,
            notes: input.notes,
            recorded_at: recordedAt,
          })
          .run();
        forgetNotInOpening(tx, id);
        syncCardBalances(tx, workspaceId, now);
      });
      recordOutcome(() => ({
        entityType: 'account',
        entityIds: [id],
        effects: { balance_updated: true },
      }));
      await invalidateTags([CacheTags.workspace(workspaceId)]);
      return this.findById(id, workspaceId);
    }

    const previousBalance = currentAccount.balance;
    const previousLastUpdated = currentAccount.last_updated;
    const previousUpdatedAt = currentAccount.updated_at;

    // Update account. last_updated is when the balance was true, which a dated
    // entry (e.g. a past month-end) says; updated_at is when the row changed.
    await this.db
      .update(this.schema.accounts)
      .set({
        balance: input.balance,
        last_updated: input.recorded_at ?? now,
        updated_at: now,
      })
      .where(
        and(eq(this.schema.accounts.id, id), eq(this.schema.accounts.workspace_id, workspaceId))
      );

    // Create history entry with compensating transaction on failure
    try {
      await (this.db as any).insert(this.schema.accountHistory).values({
        id: nanoid(),
        account_id: id,
        balance: input.balance,
        notes: input.notes,
        recorded_at: input.recorded_at || now,
      });
    } catch {
      // Compensating transaction: rollback the balance update
      await this.db
        .update(this.schema.accounts)
        .set({
          balance: previousBalance,
          last_updated: previousLastUpdated,
          updated_at: previousUpdatedAt,
        })
        .where(
          and(eq(this.schema.accounts.id, id), eq(this.schema.accounts.workspace_id, workspaceId))
        );
      throw new AccountServiceError(
        ServiceErrorCode.ACCOUNT_NOT_FOUND,
        'Failed to update balance: could not create history entry',
        500
      );
    }

    await invalidateTags([CacheTags.workspace(workspaceId)]);

    const account = await this.findById(id, workspaceId);
    recordOutcome(() => ({
      entityType: 'account',
      entityIds: [id],
      effects: {
        balance_updated: account !== null && decimalCompare(account.balance, input.balance) === 0,
      },
    }));
    return account;
  }

  async transfer(
    fromId: string,
    toId: string,
    amount: string,
    workspaceId: string,
    { retry, ...record }: TransferRecordInput & { retry?: RetryIdentity }
  ): Promise<TransferResult> {
    // The transfer row it records has no category, which a category-limited token may not write.
    await assertCategoriesAllowed([null]);
    if (fromId === toId) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Cannot transfer an account to itself',
        400
      );
    }

    if (!isValidAmount(amount)) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        positiveAmountMessage('Transfer amount'),
        400
      );
    }

    if (record.toAmount !== undefined && !isValidAmount(record.toAmount)) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        positiveAmountMessage('Amount received'),
        400
      );
    }

    const now = new Date();
    const timeZone = await this.workspaceMetaService.getTimezone(workspaceId);
    const workspaceToday = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    // Stored like other transaction dates: UTC midnight of the workspace's calendar day
    const transferDate = record.transactionDate ?? new Date(`${workspaceToday}T00:00:00.000Z`);
    if (transferDate.toISOString().slice(0, 10) > workspaceToday) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Transaction date cannot be in the future',
        400
      );
    }
    const transactionId = retry ? retryableTransactionId(workspaceId, retry) : nanoid();
    let result: TransferResult & { auditValue?: Record<string, unknown> };
    try {
      result = runTransaction(this.db, (tx) => {
        const saved =
          retry &&
          tx
            .select()
            .from(this.schema.transactions)
            .where(eq(this.schema.transactions.id, transactionId))
            .get();
        if (saved) {
          assertRetryMatches(
            saved,
            isSameTransfer(saved, fromId, toId, amount, record) &&
              matchesSavedChoice(tx, workspaceId, saved, timeZone, record.alreadyIncludedIn ?? [])
          );
          return this.savedTransferInTransaction(tx, transactionId, fromId, toId, workspaceId);
        }
        return this.transferInTransaction(tx, fromId, toId, amount, workspaceId, {
          ...record,
          transactionId,
          transactionDate: transferDate,
          now,
          timeZone,
        });
      });
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      log.error('transfer failed and was rolled back:', error);
      throw new Error('Failed to transfer: the transfer was rolled back', { cause: error });
    }

    recordOutcome(() => ({
      entityType: 'transfer',
      entityIds: [transactionId],
      effects: {
        transaction_created: result.auditValue !== undefined,
        retry_reused: result.auditValue === undefined,
        ...runTransaction(this.db, (tx) => transferBalanceEffects(tx, workspaceId, transactionId)),
      },
    }));

    if (result.auditValue) {
      void logAuditEvent({
        workspaceId,
        userId: record.createdByUserId,
        action: 'create',
        entityType: 'transaction',
        entityId: result.transactionId,
        newValue: result.auditValue,
      });
    }

    await invalidateTags([CacheTags.workspace(workspaceId)]);

    return {
      fromAccount: result.fromAccount,
      toAccount: result.toAccount,
      transactionId: result.transactionId,
    };
  }

  private savedTransferInTransaction(
    tx: DbTransaction,
    transactionId: string,
    fromId: string,
    toId: string,
    workspaceId: string
  ): TransferResult {
    const { accounts } = this.schema;
    const accountById = (id: string) =>
      tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, id), eq(accounts.workspace_id, workspaceId)))
        .get();
    const fromAccount = accountById(fromId);
    const toAccount = accountById(toId);
    if (!fromAccount || !toAccount) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    return { fromAccount, toAccount, transactionId };
  }

  transferInTransaction(
    tx: DbTransaction,
    fromId: string,
    toId: string,
    amount: string,
    workspaceId: string,
    record: TransferRecordInput & {
      transactionId?: string;
      transactionDate: Date;
      now: Date;
      timeZone: string;
    }
  ): TransferResult & { auditValue: Record<string, unknown> } {
    const { now, transactionDate: transferDate } = record;
    const accounts = this.schema.accounts;
    const findAccount = (id: string) =>
      tx
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, id),
            eq(accounts.workspace_id, workspaceId),
            isNull(accounts.deleted_at)
          )
        )
        .get();

    const fromAccount = findAccount(fromId);
    const toAccount = findAccount(toId);

    if (!fromAccount || !toAccount) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    if (fromAccount.status === 'closed' || toAccount.status === 'closed') {
      throw new AccountServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'Cannot transfer: one or both accounts are deactivated',
        400
      );
    }
    const exchange = exchangeTermsFor(fromAccount, toAccount, record);

    const parsed = safeParse(createTransactionSchema, {
      workspace_id: workspaceId,
      created_by_user_id: record.createdByUserId,
      type: 'transfer',
      amount,
      currency: fromAccount.currency,
      account_id: fromId,
      to_account_id: toId,
      transaction_date: transferDate,
      description: record.description,
    });
    if (!parsed.success) {
      throw new AccountServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        parsed.issues[0]?.message ?? 'Invalid transfer',
        400
      );
    }
    const transfer = parsed.output;
    const cardStatementDate = record.cardStatementDate
      ? assertPayableStatement(toAccount, record.cardStatementDate, transferDate)
      : null;

    const transactionId = record.transactionId ?? nanoid();
    tx.insert(this.schema.transactions)
      .values({
        id: transactionId,
        workspace_id: workspaceId,
        created_by_user_id: transfer.created_by_user_id,
        type: 'transfer',
        amount: transfer.amount,
        currency: transfer.currency,
        to_amount: exchange?.toAmount ?? null,
        to_currency: exchange?.toCurrency ?? null,
        category_id: null,
        account_id: fromId,
        to_account_id: toId,
        transaction_date: transfer.transaction_date,
        description: transfer.description,
        card_statement_date: cardStatementDate,
        created_at: now,
        updated_at: now,
      })
      .run();

    const saved = {
      id: transactionId,
      account_id: fromId,
      to_account_id: toId,
      amount: transfer.amount,
      to_amount: exchange?.toAmount ?? null,
      transaction_date: transfer.transaction_date,
      created_at: now,
    };
    const alreadyCounted = settleRecordedBalances(tx, workspaceId, saved, {
      timeZone: record.timeZone,
      includedIn: record.alreadyIncludedIn,
      sameDayDefault: record.asksAboutSameDay ? 'ask' : 'moves',
    });
    const moved = applyTransferInTx(tx, workspaceId, saved, now, alreadyCounted);
    const newFromBalance = moved.get(fromId) ?? fromAccount.balance;
    const newToBalance = moved.get(toId) ?? toAccount.balance;

    return {
      fromAccount: {
        ...fromAccount,
        balance: newFromBalance,
        last_updated: now,
        updated_at: now,
      },
      toAccount: { ...toAccount, balance: newToBalance, last_updated: now, updated_at: now },
      transactionId,
      auditValue: {
        type: 'transfer',
        amount: transfer.amount,
        currency: transfer.currency,
        category_id: null,
        account_id: fromId,
        to_account_id: toId,
        description: transfer.description || null,
        transaction_date: transfer.transaction_date.toISOString(),
        card_statement_date: cardStatementDate,
        ...(exchange && {
          to_amount: exchange.toAmount,
          to_currency: exchange.toCurrency,
        }),
      },
    };
  }

  /**
   * Close an account account (requires zero balance)
   */
  async close(id: string, workspaceId: string, closedByUserId: string | null) {
    runTransaction(this.db, (tx) =>
      this.closeInTransaction(tx, id, workspaceId, closedByUserId, new Date())
    );
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return this.findByIdIncludingClosed(id, workspaceId);
  }

  closeInTransaction(
    tx: DbTransaction,
    id: string,
    workspaceId: string,
    closedByUserId: string | null,
    now: Date
  ): void {
    const accounts = this.schema.accounts;
    const account = tx
      .select({ status: accounts.status, balance: accounts.balance, currency: accounts.currency })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, id),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      )
      .get();

    if (!account) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }

    if (account.status === 'closed') {
      throw new AccountServiceError(
        ServiceErrorCode.ALREADY_CLOSED,
        'Account already deactivated',
        400
      );
    }

    if (decimalCompare(account.balance, '0') !== 0) {
      throw new AccountServiceError(
        ServiceErrorCode.BALANCE_NOT_ZERO,
        `Cannot deactivate account with balance ${account.balance} ${account.currency}. Transfer funds out first.`,
        400
      );
    }

    tx.update(accounts)
      .set({
        status: 'closed',
        closed_at: now,
        closed_by_user_id: closedByUserId,
        updated_at: now,
      })
      .where(and(eq(accounts.id, id), eq(accounts.workspace_id, workspaceId)))
      .run();
  }

  /**
   * Reopen a closed account account
   *
   * Note: Permission check (admin-only) is handled at the API route level
   * using getAuthenticatedUser().role, not in the service layer.
   */
  async reopen(id: string, workspaceId: string) {
    const account = await this.findByIdIncludingClosed(id, workspaceId);

    if (!account) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }

    if (account.status !== 'closed') {
      throw new AccountServiceError(ServiceErrorCode.NOT_CLOSED, 'Account is not deactivated', 400);
    }

    const now = new Date();
    await this.db
      .update(this.schema.accounts)
      .set({
        status: 'active',
        closed_at: null,
        closed_by_user_id: null,
        updated_at: now,
      })
      .where(
        and(eq(this.schema.accounts.id, id), eq(this.schema.accounts.workspace_id, workspaceId))
      );

    await invalidateTags([CacheTags.workspace(workspaceId)]);

    return this.findById(id, workspaceId);
  }

  /**
   * Find account by ID including closed accounts (but not hard-deleted)
   */
  async findByIdIncludingClosed(id: string, workspaceId: string) {
    return this.db.query.accounts.findFirst({
      where: and(
        eq(this.schema.accounts.id, id),
        eq(this.schema.accounts.workspace_id, workspaceId),
        sql`${this.schema.accounts.deleted_at} IS NULL`
      ),
    });
  }

  /**
   * Get account history
   */
  async getHistory(account_id: string, workspaceId: string, perf?: PerfCollector, limit?: number) {
    // Verify account belongs to workspace
    const account = await this.findByIdIncludingClosed(account_id, workspaceId);
    if (!account) {
      throw new Error('Account not found');
    }

    return trackQuery('AccountService.getHistory', perf, async () => {
      const history = await this.db.query.accountHistory.findMany({
        where: and(eq(this.schema.accountHistory.account_id, account_id), isBalanceEntry()),
        orderBy: (accountHistory: any, { desc }: any) => [desc(accountHistory.recorded_at)],
        ...(limit ? { limit } : {}),
      });

      return history;
    });
  }

  /**
   * Get the latest balance snapshot for each account within a given month.
   * For each account, returns the most recent history entry where recorded_at <= end of month.
   * If no entry exists, falls back to initial_balance or current balance.
   */
  async getSnapshotForMonth(
    workspaceId: string,
    year: number,
    month: number,
    filters?: AccountListFilters,
    perf?: PerfCollector
  ) {
    const monthIso = addMonths(`${year}-01`, month - 1);
    const timeZone = await this.workspaceMetaService.getTimezone(workspaceId);
    const monthEnd = getStartOfMonthInTimeZone(addMonths(monthIso, 1), timeZone);
    const cacheKey = CacheKeys.accountSnapshot(
      workspaceId,
      monthIso,
      timeZone,
      hashFilters(filters ?? {})
    );

    return cacheOrFetch(cacheKey, { ttl: 3600, tags: [CacheTags.workspace(workspaceId)] }, () =>
      trackQuery('AccountService.getSnapshotForMonth', perf, async () => {
        const allAccounts = await this.findAll(workspaceId, {
          ...filters,
          includeInactive: true,
        });

        perf?.recordPhase('AccountService.getSnapshotForMonth.accountCount', allAccounts.length);

        if (allAccounts.length === 0) {
          return [];
        }

        // Fetch one latest history row per account, chunked to avoid parameter limits.
        // Two-step approach: 1) get max recorded_at per account, 2) fetch full rows.
        // This avoids dialect-specific raw SQL (DISTINCT ON for PG, self-join for SQLite)
        // and works through Drizzle's query builder on all drivers.
        const accountIds = allAccounts.map((a) => a.id);
        const idChunks = this.chunkIds(accountIds, 500);
        perf?.recordPhase('AccountService.getSnapshotForMonth.chunkCount', idChunks.length);
        const historyTable = this.schema.accountHistory;
        const allHistory: Array<{ account_id: string; balance: string; recorded_at: Date }> = [];

        for (const chunk of idChunks) {
          // Step 1: Get the max recorded_at per account_id
          const maxDates = await (this.db as any)
            .select({
              account_id: historyTable.account_id,
              max_recorded_at: sql<string>`MAX(${historyTable.recorded_at})`.as('max_recorded_at'),
            })
            .from(historyTable)
            .where(
              and(inArray(historyTable.account_id, chunk), lt(historyTable.recorded_at, monthEnd))
            )
            .groupBy(historyTable.account_id);

          if (maxDates.length === 0) continue;

          // Step 2: Fetch full rows matching (account_id, max_recorded_at) pairs
          const conditions = maxDates.map(
            (row: any) =>
              sql`(${historyTable.account_id} = ${row.account_id} AND ${historyTable.recorded_at} = ${row.max_recorded_at})`
          );

          const rows = await (this.db as any)
            .select({
              account_id: historyTable.account_id,
              balance: historyTable.balance,
              recorded_at: historyTable.recorded_at,
            })
            .from(historyTable)
            .where(sql.join(conditions, sql` OR `));

          for (const row of rows) {
            allHistory.push({
              account_id: row.account_id,
              balance: row.balance,
              recorded_at:
                row.recorded_at instanceof Date ? row.recorded_at : new Date(row.recorded_at),
            });
          }
        }
        perf?.recordPhase(
          'AccountService.getSnapshotForMonth.historyRowsFetched',
          allHistory.length
        );

        // Build lookup map: keep only the most recent entry per account
        const historyMap = new Map<string, (typeof allHistory)[0]>();
        for (const history of allHistory) {
          const existing = historyMap.get(history.account_id);
          if (!existing || history.recorded_at > existing.recorded_at) {
            historyMap.set(history.account_id, history);
          }
        }

        // An account existed in the month if it had a balance recorded by its end.
        // created_at alone is not enough: an account entered later with a dated
        // opening balance was created after the month it opened in.
        const accountsExistingAtTime = allAccounts.filter(
          (account) => historyMap.has(account.id) || new Date(account.created_at) < monthEnd
        );

        const cardBalances = runTransaction(this.db, (tx) =>
          cardBalancesOnDay(
            tx,
            workspaceId,
            accountsExistingAtTime
              .filter((account) => account.type === 'credit_card')
              .map((account) => account.id),
            lastDayOfMonth(monthIso)
          )
        );

        // Map accounts to snapshots with O(1) lookups
        const snapshots = accountsExistingAtTime.map((account) => {
          const history = historyMap.get(account.id);

          return {
            ...account,
            snapshot_balance:
              cardBalances.get(account.id) ??
              history?.balance ??
              account.initial_balance ??
              account.balance,
            snapshot_date: history?.recorded_at || account.created_at,
          };
        });

        return snapshots;
      })
    );
  }

  /**
   * Get total accounts by currency
   */
  async getTotalByCurrency(workspaceId: string, perf?: PerfCollector) {
    return trackQuery('AccountService.getTotalByCurrency', perf, async () => {
      const result = await (this.db as any)
        .select({
          currency: this.schema.accounts.currency,
          total: sumAmount(this.schema.accounts.balance),
        })
        .from(this.schema.accounts)
        .where(
          and(
            eq(this.schema.accounts.workspace_id, workspaceId),
            sql`${this.schema.accounts.deleted_at} IS NULL`,
            eq(this.schema.accounts.status, 'active')
          )
        )
        .groupBy(this.schema.accounts.currency);

      return result;
    });
  }

  /**
   * Get total accounts by type
   */
  async getTotalByType(workspaceId: string, perf?: PerfCollector) {
    return trackQuery('AccountService.getTotalByType', perf, async () => {
      const result = await (this.db as any)
        .select({
          type: this.schema.accounts.type,
          currency: this.schema.accounts.currency,
          total: sumAmount(this.schema.accounts.balance),
          count: sql<number>`count(*)`,
        })
        .from(this.schema.accounts)
        .where(
          and(
            eq(this.schema.accounts.workspace_id, workspaceId),
            sql`${this.schema.accounts.deleted_at} IS NULL`,
            eq(this.schema.accounts.status, 'active')
          )
        )
        .groupBy(this.schema.accounts.type, this.schema.accounts.currency);

      return result;
    });
  }

  /**
   * Get total balances by account class and currency.
   * Used for portfolio summary: Accounts (liquid+non_liquid) vs Debt.
   */
  async getTotalByClass(
    workspaceId: string,
    perf?: PerfCollector
  ): Promise<Array<{ account_class: string; currency: string; total: string; count: number }>> {
    return trackQuery('AccountService.getTotalByClass', perf, async () => {
      const result = await (this.db as any)
        .select({
          account_class: this.schema.accounts.account_class,
          currency: this.schema.accounts.currency,
          total: sumAmount(this.schema.accounts.balance),
          count: sql<number>`count(*)`,
        })
        .from(this.schema.accounts)
        .where(
          and(
            eq(this.schema.accounts.workspace_id, workspaceId),
            sql`${this.schema.accounts.deleted_at} IS NULL`,
            eq(this.schema.accounts.status, 'active')
          )
        )
        .groupBy(this.schema.accounts.account_class, this.schema.accounts.currency);

      return result;
    });
  }

  /**
   * Find all closed accounts for a workspace
   */
  async findAllClosed(
    workspaceId: string,
    filters?: {
      type?: AccountType;
      currency?: Currency;
    },
    perf?: PerfCollector
  ) {
    const conditions = [
      eq(this.schema.accounts.workspace_id, workspaceId),
      eq(this.schema.accounts.status, 'closed'),
      sql`${this.schema.accounts.deleted_at} IS NULL`,
    ];

    if (filters?.type) {
      conditions.push(eq(this.schema.accounts.type, filters.type));
    }
    if (filters?.currency) {
      conditions.push(eq(this.schema.accounts.currency, filters.currency));
    }

    return trackQuery('AccountService.findAllClosed', perf, async () => {
      return this.db.query.accounts.findMany({
        where: and(...conditions),
        orderBy: (_accounts: any, { desc }: any) => [desc(this.schema.accounts.closed_at)],
      });
    });
  }

  /**
   * Get all accounts with their history for forecast calculations
   */
  async findAllWithHistory(workspaceId: string, perf?: PerfCollector) {
    const allAccounts = await this.findAll(workspaceId);
    return this.attachHistoryToAccounts(allAccounts, perf, 'AccountService.findAllWithHistory');
  }

  /**
   * Get forecast-scoped active accounts with history for a workspace.
   * Filters by currency first and excludes debt accounts before loading history.
   */
  async findAllWithHistoryForForecast(
    workspaceId: string,
    currency: Currency,
    perf?: PerfCollector
  ) {
    const currencyAccounts = await this.findAll(workspaceId, { currency });
    const forecastAccounts = currencyAccounts.filter((account) => account.account_class !== 'debt');

    return this.attachHistoryToAccounts(
      forecastAccounts,
      perf,
      'AccountService.findAllWithHistoryForForecast'
    );
  }

  /**
   * Calculate balance from transactions (reference only, not stored).
   * calculated = initial_balance + SUM(income) - SUM(expenses) + SUM(transfers_in) - SUM(transfers_out)
   */
  /**
   * Get the last recorded balance before the start of a given month.
   * Returns the balance from the most recent history entry before the month,
   * or falls back to initial_balance if no history exists.
   */
  async getLastBalanceBefore(
    accountId: string,
    workspaceId: string,
    year: number,
    month: number
  ): Promise<string | null> {
    const account = await this.findByIdIncludingClosed(accountId, workspaceId);
    if (!account) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }

    const monthIso = addMonths(`${year}-01`, month - 1);
    if (account.type === 'credit_card') {
      const dayBefore = lastDayOfMonth(addMonths(monthIso, -1));
      return (
        runTransaction(this.db, (tx) =>
          cardBalancesOnDay(tx, workspaceId, [accountId], dayBefore)
        ).get(accountId) ?? null
      );
    }

    const timeZone = await this.workspaceMetaService.getTimezone(workspaceId);
    const lastEntry = await this.db.query.accountHistory.findFirst({
      where: and(
        eq(this.schema.accountHistory.account_id, accountId),
        lt(this.schema.accountHistory.recorded_at, getStartOfMonthInTimeZone(monthIso, timeZone))
      ),
      orderBy: (h: any, { desc }: any) => [desc(h.recorded_at)],
    });

    return lastEntry?.balance ?? account.initial_balance ?? null;
  }

  /**
   * Transfer account ownership to a different user.
   * Admin-only check is enforced at API layer.
   */
  async transferOwnership(accountId: string, newOwnerId: string, workspaceId: string) {
    const account = await this.findByIdIncludingClosed(accountId, workspaceId);
    if (!account) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }

    const owner = await this.db.query.users.findFirst({
      where: and(
        eq(this.schema.users.id, newOwnerId),
        eq(this.schema.users.workspace_id, workspaceId),
        sql`${this.schema.users.deleted_at} IS NULL`
      ),
    });
    if (!owner) {
      throw new AccountServiceError(
        ServiceErrorCode.USER_NOT_FOUND,
        'Owner user not found in workspace',
        404
      );
    }

    await this.db
      .update(this.schema.accounts)
      .set({
        created_by_user_id: newOwnerId,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(this.schema.accounts.id, accountId),
          eq(this.schema.accounts.workspace_id, workspaceId)
        )
      );

    await invalidateTags([CacheTags.workspace(workspaceId)]);
  }

  /**
   * Get account counts grouped by category ID
   */
  async countClosed(workspaceId: string, ownerUserId?: string): Promise<number> {
    const conditions = [
      eq(this.schema.accounts.workspace_id, workspaceId),
      eq(this.schema.accounts.status, 'closed'),
      sql`${this.schema.accounts.deleted_at} IS NULL`,
    ];

    if (ownerUserId) {
      conditions.push(eq(this.schema.accounts.created_by_user_id, ownerUserId));
    }

    const result = await (this.db as any)
      .select({
        count: sql<number>`count(*)`,
      })
      .from(this.schema.accounts)
      .where(and(...conditions));

    return result[0]?.count ?? 0;
  }

  async countByCategory(workspaceId: string) {
    const result = await (this.db as any)
      .select({
        category_id: this.schema.accounts.category_id,
        count: sql<number>`count(*)`,
      })
      .from(this.schema.accounts)
      .where(
        and(
          eq(this.schema.accounts.workspace_id, workspaceId),
          sql`${this.schema.accounts.deleted_at} IS NULL`,
          eq(this.schema.accounts.status, 'active'),
          sql`${this.schema.accounts.category_id} IS NOT NULL`
        )
      )
      .groupBy(this.schema.accounts.category_id);

    return result as Array<{ category_id: string; count: number }>;
  }
}
