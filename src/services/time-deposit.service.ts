import { and, eq, isNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type Database, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { logAuditEvent } from '@/lib/audit-log';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { upsertScheduleSchema } from '@/lib/contracts/schedule';
import {
  closeDepositSchema,
  depositTermsSchema,
  rolloverDepositSchema,
  type CloseDepositInput,
  type DepositTerm,
  type DepositTermsInput,
  type RolloverDepositInput,
} from '@/lib/contracts/time-deposit';
import { daysBetween, monthOfDate, shiftDate } from '@/lib/finance/months';
import { decimalCompare } from '@/lib/utils/decimal';
import { normalizeAmount } from '@/lib/validation/amount';
import type { AccountService, CreateAccountInput } from './account.service';
import { parseInput } from './base/parse-input';
import type { PreparedPayment, ScheduleService } from './schedule.service';
import { AccountServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

type ScheduleRow = typeof import('@/db').accountSchedules.$inferSelect;

function firstPaymentDate(frequency: string, purchaseDate: string): string | null {
  return frequency === 'monthly' ? shiftDate(purchaseDate, 1) : null;
}

function refuse(message: string, status = 400): never {
  throw new AccountServiceError(ServiceErrorCode.VALIDATION_ERROR, message, status);
}

export class TimeDepositService {
  private meta: WorkspaceMetaService;

  constructor(
    private db: IDatabase,
    private accounts: AccountService,
    private schedules: ScheduleService
  ) {
    this.meta = new WorkspaceMetaService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  async create(account: CreateAccountInput, termsInput: DepositTermsInput) {
    if (account.type !== 'time_deposit') refuse('Deposit terms belong to a time deposit');
    const terms = parseInput(depositTermsSchema, termsInput);
    const prepared = await this.accounts.prepareCreate(account);
    const accountId = prepared.account.id;
    if (terms.payout_account_id) {
      await this.schedules.checkPayoutAccount(
        account.workspace_id,
        accountId,
        account.currency,
        terms.payout_account_id
      );
    }
    const schedule = parseInput(upsertScheduleSchema, {
      instrument_group: 'time_deposit',
      principal: account.balance,
      coupon_rate_pct: terms.coupon_rate_pct,
      frequency: terms.frequency,
      first_payment_date: firstPaymentDate(terms.frequency, terms.purchase_date),
      purchase_date: terms.purchase_date,
      maturity_date: terms.maturity_date,
      payout_account_id: terms.payout_account_id ?? null,
    });

    const created = runTransaction(this.db, (tx) => {
      const row = this.accounts.insertPrepared(tx, prepared);
      tx.insert(this.schema.accountSchedules)
        .values({
          account_id: accountId,
          workspace_id: account.workspace_id,
          created_by_user_id: account.created_by_user_id,
          instrument_group: 'time_deposit',
          principal: normalizeAmount(schedule.principal),
          coupon_rate_pct: schedule.coupon_rate_pct ?? null,
          frequency: schedule.frequency,
          first_payment_date: schedule.first_payment_date ?? null,
          purchase_date: schedule.purchase_date,
          maturity_date: schedule.maturity_date ?? null,
          payout_account_id: schedule.payout_account_id ?? null,
        })
        .run();
      return row;
    });
    await invalidateTags([CacheTags.workspace(account.workspace_id)]);
    return created;
  }

  async termsFor(
    workspaceId: string,
    accountIds: string[],
    now: Date = new Date()
  ): Promise<Map<string, DepositTerm>> {
    if (accountIds.length === 0) return new Map();
    const { accountSchedules } = this.schema;
    const [rows, today, open] = await Promise.all([
      this.typedDb
        .select()
        .from(accountSchedules)
        .where(eq(accountSchedules.workspace_id, workspaceId)),
      this.meta.getWorkspaceToday(workspaceId, now),
      this.schedules.listOpenPayments(workspaceId, {}, now),
    ]);
    const wanted = new Set(accountIds);
    const terms = new Map<string, DepositTerm>();
    for (const row of rows) {
      if (!wanted.has(row.account_id) || !row.maturity_date || row.coupon_rate_pct === null) {
        continue;
      }
      const maturityMonth = monthOfDate(row.maturity_date);
      const payment = open.payments.find(
        (entry) => entry.account_id === row.account_id && entry.month === maturityMonth
      );
      const daysLeft = daysBetween(today, row.maturity_date);
      terms.set(row.account_id, {
        account_id: row.account_id,
        rate_pct: row.coupon_rate_pct,
        frequency: row.frequency,
        purchase_date: row.purchase_date,
        maturity_date: row.maturity_date,
        days_left: daysLeft,
        matured: daysLeft <= 0,
        maturity_interest: payment?.amount ?? null,
        interest_open: Boolean(payment?.recordable),
        payout_account_id: row.payout_account_id,
      });
    }
    return terms;
  }

  private async requireMatured(workspaceId: string, accountId: string, now: Date) {
    const { accounts, accountSchedules } = this.schema;
    const [[account], [schedule], today] = await Promise.all([
      this.typedDb
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.workspace_id, workspaceId),
            isNull(accounts.deleted_at)
          )
        ),
      this.typedDb
        .select()
        .from(accountSchedules)
        .where(
          and(
            eq(accountSchedules.account_id, accountId),
            eq(accountSchedules.workspace_id, workspaceId)
          )
        ),
      this.meta.getWorkspaceToday(workspaceId, now),
    ]);
    if (!account) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    if (account.type !== 'time_deposit') refuse('This account is not a time deposit');
    if (account.status === 'closed') {
      throw new AccountServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'This deposit is already closed'
      );
    }
    if (!schedule?.maturity_date) refuse('Add the terms of this deposit first');
    if (schedule.maturity_date > today) refuse('This deposit has not matured yet');
    const maturityMonth = monthOfDate(schedule.maturity_date);
    const { payments } = await this.schedules.listOpenPayments(workspaceId, { accountId }, now);
    if (payments.some((payment) => payment.recordable && payment.month < maturityMonth)) {
      refuse('Record the open interest payments of this term on Schedule first', 409);
    }
    return { account, schedule: schedule as ScheduleRow & { maturity_date: string }, today };
  }

  private async prepareInterest(
    workspaceId: string,
    userId: string,
    accountId: string,
    maturityDate: string,
    interest: { amount: string; landing_account_id: string; category_id: string },
    now: Date
  ): Promise<PreparedPayment> {
    return this.schedules.prepareRecordPayment(
      workspaceId,
      userId,
      {
        account_id: accountId,
        month: monthOfDate(maturityDate),
        amount: interest.amount,
        date: maturityDate,
        landing_account_id: interest.landing_account_id,
        category_id: interest.category_id,
      },
      now
    );
  }

  async rollover(
    workspaceId: string,
    userId: string,
    accountId: string,
    input: RolloverDepositInput,
    now: Date = new Date()
  ) {
    const valid = parseInput(rolloverDepositSchema, input);
    const { account, schedule } = await this.requireMatured(workspaceId, accountId, now);
    const purchaseDate = schedule.maturity_date;
    if (valid.maturity_date <= purchaseDate) {
      refuse('The next term must mature after the current one');
    }
    const payment = valid.interest
      ? await this.prepareInterest(
          workspaceId,
          userId,
          accountId,
          purchaseDate,
          valid.interest,
          now
        )
      : null;
    const terms = parseInput(upsertScheduleSchema, {
      instrument_group: 'time_deposit',
      principal: account.balance,
      coupon_rate_pct: valid.coupon_rate_pct,
      frequency: schedule.frequency,
      first_payment_date: firstPaymentDate(schedule.frequency, purchaseDate),
      purchase_date: purchaseDate,
      maturity_date: valid.maturity_date,
    });
    const { accountSchedules, accountRateSteps } = this.schema;
    const steps = await this.typedDb
      .select({ id: accountRateSteps.id })
      .from(accountRateSteps)
      .where(
        and(
          eq(accountRateSteps.workspace_id, workspaceId),
          eq(accountRateSteps.account_id, accountId)
        )
      );

    runTransaction(this.db, (tx) => {
      if (payment) this.schedules.writeRecordedPayment(tx, payment);
      tx.update(accountSchedules)
        .set({
          principal: normalizeAmount(terms.principal),
          coupon_rate_pct: terms.coupon_rate_pct ?? null,
          first_payment_date: terms.first_payment_date ?? null,
          purchase_date: terms.purchase_date,
          maturity_date: terms.maturity_date ?? null,
          disposed_on: null,
          updated_at: now,
        })
        .where(
          and(
            eq(accountSchedules.account_id, accountId),
            eq(accountSchedules.workspace_id, workspaceId)
          )
        )
        .run();
      if (steps.length > 0) {
        tx.insert(accountRateSteps)
          .values({
            id: nanoid(),
            workspace_id: workspaceId,
            account_id: accountId,
            effective_from: purchaseDate,
            rate_pct: valid.coupon_rate_pct,
          })
          .onConflictDoUpdate({
            target: [accountRateSteps.account_id, accountRateSteps.effective_from],
            set: { rate_pct: valid.coupon_rate_pct, updated_at: now },
          })
          .run();
      }
    });
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return {
      account_id: accountId,
      purchase_date: purchaseDate,
      maturity_date: valid.maturity_date,
      interest_transaction_id: payment?.recorded.transaction_id ?? null,
    };
  }

  async close(
    workspaceId: string,
    userId: string,
    accountId: string,
    input: CloseDepositInput,
    now: Date = new Date()
  ) {
    const valid = parseInput(closeDepositSchema, input);
    const { account, schedule } = await this.requireMatured(workspaceId, accountId, now);
    if (valid.landing_account_id === accountId) refuse('Choose another account for the money');
    const { accounts } = this.schema;
    const [landing] = await this.typedDb
      .select({
        currency: accounts.currency,
        account_class: accounts.account_class,
        status: accounts.status,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, valid.landing_account_id),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      );
    if (!landing || landing.status !== 'active') refuse('The receiving account was not found');
    if (landing.account_class !== 'liquid') refuse('The money must go to a liquid account');
    if (landing.currency !== account.currency) {
      refuse(`The receiving account must be in ${account.currency}, like the deposit`);
    }

    const payment = valid.interest
      ? await this.prepareInterest(
          workspaceId,
          userId,
          accountId,
          schedule.maturity_date,
          {
            ...valid.interest,
            landing_account_id: valid.landing_account_id,
          },
          now
        )
      : null;
    const transferDate = new Date(`${schedule.maturity_date}T00:00:00.000Z`);
    const timeZone = await this.meta.getTimezone(workspaceId);
    const hasBalance = decimalCompare(account.balance, '0') > 0;

    const transfer = runTransaction(this.db, (tx) => {
      if (payment) this.schedules.writeRecordedPayment(tx, payment);
      const moved = hasBalance
        ? this.accounts.transferInTransaction(
            tx,
            accountId,
            valid.landing_account_id,
            normalizeAmount(account.balance),
            workspaceId,
            {
              createdByUserId: userId,
              description: `${account.name} matured`,
              transactionDate: transferDate,
              now,
              timeZone,
            }
          )
        : null;
      this.accounts.closeInTransaction(tx, accountId, workspaceId, userId, now);
      return moved;
    });

    if (transfer) {
      void logAuditEvent({
        workspaceId,
        userId,
        action: 'create',
        entityType: 'transaction',
        entityId: transfer.transactionId,
        newValue: transfer.auditValue,
      });
    }
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return {
      account_id: accountId,
      transfer_transaction_id: transfer?.transactionId ?? null,
      interest_transaction_id: payment?.recorded.transaction_id ?? null,
    };
  }
}
