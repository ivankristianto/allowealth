import { createHash } from 'node:crypto';
import { normalizeAmount } from '@/lib/validation/amount';
import { ServiceError, ServiceErrorCode } from './service-errors';

export interface RetryIdentity {
  key: string;
  userId: string;
}

export function retryableTransactionId(
  workspaceId: string,
  { key, userId }: RetryIdentity
): string {
  return createHash('sha256')
    .update(JSON.stringify([workspaceId, userId, key]))
    .digest('base64url');
}

export function isSameAmount(
  saved: string | null | undefined,
  retried: string | null | undefined
): boolean {
  if (saved == null || retried == null) return (saved ?? null) === (retried ?? null);
  return normalizeAmount(saved) === normalizeAmount(retried);
}

export function assertRetryMatches(
  saved: { id: string; deleted_at: Date | null },
  hasSameContent: boolean
): void {
  if (saved.deleted_at) {
    throw new ServiceError(
      ServiceErrorCode.DUPLICATE_TRANSACTION,
      'This entry was already saved, and then deleted. Nothing was saved this time.',
      409
    );
  }
  if (!hasSameContent) {
    throw new ServiceError(
      ServiceErrorCode.DUPLICATE_TRANSACTION,
      'This entry was already saved with different details. Your changes were not saved.',
      409,
      { transaction_id: saved.id }
    );
  }
}
