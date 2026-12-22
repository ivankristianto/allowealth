import { and, eq, isNull } from 'drizzle-orm';
import { type DbTransaction, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import { logAuditEvent } from '@/lib/audit-log';
import { isExchange } from '@/lib/finance/exchange';
import { assertCategoriesAllowed, assertOwnTransaction } from '@/lib/token-write-limits';
import { isValidAmount, normalizeAmount, positiveAmountMessage } from '@/lib/validation/amount';
import { AccountService, exchangeTermsFor } from './account.service';
import { ServiceErrorCode, TransactionServiceError } from './service-errors';
import { moveTransferBalances, type TransferMovement } from './transfer-balances';
import { WorkspaceMetaService } from './workspace-meta.service';

export interface UpdateExchangeInput {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  toAmount: string;
  description?: string;
  transactionDate?: Date;
}

interface ExchangeRow {
  account_id: string;
  to_account_id: string | null;
  amount: string;
  to_amount: string | null;
}

function validationError(message: string): TransactionServiceError {
  return new TransactionServiceError(ServiceErrorCode.VALIDATION_ERROR, message, 400);
}

function movementOf(row: ExchangeRow): TransferMovement {
  return {
    fromId: row.account_id,
    toId: row.to_account_id ?? row.account_id,
    sent: row.amount,
    received: row.to_amount ?? row.amount,
  };
}

export function undoExchangeInTx(
  tx: DbTransaction,
  workspaceId: string,
  row: ExchangeRow,
  now: Date
): void {
  moveTransferBalances(tx, workspaceId, { undo: movementOf(row) }, () => 'Exchange deleted', now);
}

export class ExchangeService {
  private db: IDatabase;
  private accountService: AccountService;
  private workspaceMetaService: WorkspaceMetaService;

  private get schema() {
    return getActiveSchema();
  }

  constructor(db: IDatabase) {
    this.db = db;
    this.accountService = new AccountService(db);
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  async update(id: string, workspaceId: string, userId: string, input: UpdateExchangeInput) {
    const { transactions } = this.schema;
    const existing = await this.db.query.transactions.findFirst({
      where: and(
        eq(transactions.id, id),
        eq(transactions.workspace_id, workspaceId),
        isNull(transactions.deleted_at)
      ),
    });
    if (!existing) {
      throw new TransactionServiceError(
        ServiceErrorCode.TRANSACTION_NOT_FOUND,
        'Transaction not found',
        404
      );
    }
    if (existing.type !== 'transfer' || !isExchange(existing)) {
      throw validationError('Only an exchange between two currencies can be edited here');
    }
    await assertOwnTransaction(existing);
    await assertCategoriesAllowed([null]);
    if (input.fromAccountId === input.toAccountId) {
      throw validationError('Cannot transfer an account to itself');
    }
    if (!isValidAmount(input.amount)) throw validationError(positiveAmountMessage('Amount sent'));
    if (!isValidAmount(input.toAmount)) {
      throw validationError(positiveAmountMessage('Amount received'));
    }
    if (input.description !== undefined && input.description.length > 500) {
      throw validationError('Description must not exceed 500 characters');
    }

    const [from, to] = await Promise.all([
      this.accountService.findByIdIncludingClosed(input.fromAccountId, workspaceId),
      this.accountService.findByIdIncludingClosed(input.toAccountId, workspaceId),
    ]);
    if (!from || !to) {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_NOT_FOUND,
        'Account not found',
        404
      );
    }
    if (from.status === 'closed' || to.status === 'closed') {
      throw new TransactionServiceError(
        ServiceErrorCode.ACCOUNT_CLOSED,
        'Cannot transfer: one or both accounts are deactivated',
        400
      );
    }
    const terms = exchangeTermsFor(from, to, { toAmount: input.toAmount });
    if (!terms) throw validationError('An exchange needs accounts in two different currencies');

    const transactionDate = input.transactionDate ?? existing.transaction_date;
    const today = await this.workspaceMetaService.getWorkspaceToday(workspaceId);
    if (transactionDate.toISOString().slice(0, 10) > today) {
      throw validationError('Transaction date cannot be in the future');
    }

    const amount = normalizeAmount(input.amount);
    const description = input.description ?? existing.description ?? '';
    const now = new Date();
    const updated = {
      account_id: from.id,
      to_account_id: to.id,
      amount,
      to_amount: terms.toAmount,
    };

    runTransaction(this.db, (tx) => {
      const current = tx
        .select({
          account_id: transactions.account_id,
          to_account_id: transactions.to_account_id,
          amount: transactions.amount,
          to_amount: transactions.to_amount,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.id, id),
            eq(transactions.workspace_id, workspaceId),
            isNull(transactions.deleted_at)
          )
        )
        .get();
      if (!current || !isExchange(current)) {
        throw new TransactionServiceError(
          ServiceErrorCode.TRANSACTION_NOT_FOUND,
          'Transaction not found',
          404
        );
      }
      tx.update(transactions)
        .set({
          ...updated,
          currency: from.currency,
          to_currency: terms.toCurrency,
          description,
          transaction_date: transactionDate,
          card_statement_date:
            to.id === existing.to_account_id ? existing.card_statement_date : null,
          updated_at: now,
          updated_by_user_id: userId,
        })
        .where(and(eq(transactions.id, id), eq(transactions.workspace_id, workspaceId)))
        .run();
      moveTransferBalances(
        tx,
        workspaceId,
        { undo: movementOf(current), apply: movementOf(updated) },
        () => 'Exchange edited',
        now
      );
    });

    const before: Record<string, unknown> = {
      amount: existing.amount,
      currency: existing.currency,
      to_amount: existing.to_amount,
      to_currency: existing.to_currency,
      account_id: existing.account_id,
      to_account_id: existing.to_account_id,
      description: existing.description ?? '',
      transaction_date: existing.transaction_date.toISOString(),
    };
    const after: Record<string, unknown> = {
      ...updated,
      currency: from.currency,
      to_currency: terms.toCurrency,
      description,
      transaction_date: transactionDate.toISOString(),
    };
    const changed = Object.keys(after).filter((key) => before[key] !== after[key]);
    if (changed.length > 0) {
      void logAuditEvent({
        workspaceId,
        userId,
        action: 'update',
        entityType: 'transaction',
        entityId: id,
        oldValue: Object.fromEntries(changed.map((key) => [key, before[key]])),
        newValue: Object.fromEntries(changed.map((key) => [key, after[key]])),
      });
    }
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return { transactionId: id };
  }
}
