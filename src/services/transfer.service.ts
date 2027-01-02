import { and, eq, isNull } from 'drizzle-orm';
import { type DbTransaction, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { logAuditEvent } from '@/lib/audit-log';
import { recordOutcome } from '@/lib/events';
import { assertCategoriesAllowed, assertOwnTransaction } from '@/lib/token-write-limits';
import { isValidAmount, normalizeAmount, positiveAmountMessage } from '@/lib/validation/amount';
import { exchangeTermsFor } from './account.service';
import { ServiceErrorCode, TransactionServiceError } from './service-errors';
import {
  assertAnswered,
  balanceMovingTransferIds,
  cardsIncluding,
  reviseTransferInTx,
  settleCardBalances,
  transferBalanceEffects,
  transferNote,
  type TransferSide,
} from './transfer-balances';
import { WorkspaceMetaService } from './workspace-meta.service';

export interface UpdateTransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  toAmount?: string;
  description?: string;
  transactionDate?: Date;
  alreadyIncludedIn?: readonly TransferSide[];
  asksAboutSameDay?: boolean;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function validationError(message: string): TransactionServiceError {
  return new TransactionServiceError(ServiceErrorCode.VALIDATION_ERROR, message, 400);
}

function notFound(): TransactionServiceError {
  return new TransactionServiceError(
    ServiceErrorCode.TRANSACTION_NOT_FOUND,
    'Transaction not found',
    404
  );
}

export class TransferService {
  private workspaceMetaService: WorkspaceMetaService;

  constructor(private db: IDatabase) {
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private findLive(tx: DbTransaction, id: string, workspaceId: string) {
    const { transactions } = this.schema;
    return tx
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.id, id),
          eq(transactions.workspace_id, workspaceId),
          isNull(transactions.deleted_at)
        )
      )
      .get();
  }

  private findOpenAccount(tx: DbTransaction, id: string, workspaceId: string) {
    const { accounts } = this.schema;
    const account = tx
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
        'Cannot transfer: one or both accounts are deactivated',
        400
      );
    }
    return account;
  }

  private assertValidInput(input: UpdateTransferInput): void {
    if (input.fromAccountId === input.toAccountId) {
      throw validationError('Cannot transfer an account to itself');
    }
    if (!isValidAmount(input.amount)) {
      throw validationError(positiveAmountMessage('Transfer amount'));
    }
    if (input.toAmount !== undefined && !isValidAmount(input.toAmount)) {
      throw validationError(positiveAmountMessage('Amount received'));
    }
    if (input.description !== undefined && input.description.length > 500) {
      throw validationError('Description must not exceed 500 characters');
    }
  }

  async savedAnswer(id: string, workspaceId: string) {
    return runTransaction(this.db, (tx) => {
      const transfer = this.findLive(tx, id, workspaceId);
      if (!transfer || transfer.type !== 'transfer') throw notFound();
      return {
        fromAccountId: transfer.account_id,
        toAccountId: transfer.to_account_id,
        transactionDate: isoDay(transfer.transaction_date),
        alreadyIncludedIn: cardsIncluding(tx, workspaceId, transfer),
      };
    });
  }

  async update(id: string, workspaceId: string, userId: string, input: UpdateTransferInput) {
    const existing = await this.db.query.transactions.findFirst({
      where: and(
        eq(this.schema.transactions.id, id),
        eq(this.schema.transactions.workspace_id, workspaceId),
        isNull(this.schema.transactions.deleted_at)
      ),
    });
    if (!existing) throw notFound();
    if (existing.type !== 'transfer') throw validationError('Only a transfer can be edited here');
    await assertOwnTransaction(existing);
    await assertCategoriesAllowed([null]);
    this.assertValidInput(input);
    const today = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    if (input.transactionDate && isoDay(input.transactionDate) > today) {
      throw validationError('Transaction date cannot be in the future');
    }

    const now = new Date();
    const { before, after } = runTransaction(this.db, (tx) => {
      const current = this.findLive(tx, id, workspaceId);
      if (!current || current.type !== 'transfer') throw notFound();
      const from = this.findOpenAccount(tx, input.fromAccountId, workspaceId);
      const to = this.findOpenAccount(tx, input.toAccountId, workspaceId);
      const exchange = exchangeTermsFor(from, to, { toAmount: input.toAmount });
      if (exchange && balanceMovingTransferIds(tx, [id]).size === 0) {
        throw validationError(
          'This transfer was imported and never changed your balances, so it cannot become an exchange. Delete it and record the exchange with Transfer'
        );
      }

      const transactionDate = input.transactionDate ?? current.transaction_date;
      const paysSameBill =
        to.id === current.to_account_id &&
        current.card_statement_date !== null &&
        current.card_statement_date < isoDay(transactionDate);
      const next = {
        account_id: from.id,
        to_account_id: to.id,
        amount: normalizeAmount(input.amount),
        currency: from.currency,
        to_amount: exchange?.toAmount ?? null,
        to_currency: exchange?.toCurrency ?? null,
        description: input.description ?? current.description ?? '',
        transaction_date: transactionDate,
        card_statement_date: paysSameBill ? current.card_statement_date : null,
      };
      const cardsBefore = cardsIncluding(tx, workspaceId, current).map((side) =>
        side === 'from' ? current.account_id : (current.to_account_id ?? '')
      );
      tx.update(this.schema.transactions)
        .set({ ...next, updated_at: now, updated_by_user_id: userId })
        .where(eq(this.schema.transactions.id, id))
        .run();
      if (input.alreadyIncludedIn) {
        settleCardBalances(
          tx,
          workspaceId,
          { ...next, id, type: 'transfer' },
          input.alreadyIncludedIn
        );
      } else if (input.asksAboutSameDay) {
        assertAnswered(tx, workspaceId, { ...next, id }, cardsBefore);
      }
      reviseTransferInTx(tx, workspaceId, current, next, transferNote(next, 'edited'), now);
      return { before: current, after: next };
    });
    recordOutcome(() => ({
      entityType: 'transfer',
      entityIds: [id],
      effects: {
        transaction_updated: true,
        ...runTransaction(this.db, (tx) => transferBalanceEffects(tx, workspaceId, id)),
      },
    }));

    const auditValue = (row: typeof after | typeof before): Record<string, unknown> => ({
      amount: row.amount,
      currency: row.currency,
      to_amount: row.to_amount,
      to_currency: row.to_currency,
      account_id: row.account_id,
      to_account_id: row.to_account_id,
      description: row.description ?? '',
      transaction_date: row.transaction_date.toISOString(),
      card_statement_date: row.card_statement_date,
    });
    const oldValue = auditValue(before);
    const newValue = auditValue(after);
    const changed = Object.keys(newValue).filter((key) => oldValue[key] !== newValue[key]);
    if (changed.length > 0) {
      void logAuditEvent({
        workspaceId,
        userId,
        action: 'update',
        entityType: 'transaction',
        entityId: id,
        oldValue: Object.fromEntries(changed.map((key) => [key, oldValue[key]])),
        newValue: Object.fromEntries(changed.map((key) => [key, newValue[key]])),
      });
    }
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return { transactionId: id };
  }
}
