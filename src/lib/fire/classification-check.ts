/**
 * What the FIRE report asks the user to check: expense categories still counted as everyday
 * spending that look paid back or carry a large share of spending, and asset accounts left as
 * `other`. Server only: the share test uses decimal.js.
 */
import type { FireCategory } from '@/lib/contracts/fire-analytics';
import type { Currency } from '@/lib/constants/currency';
import {
  categoryAcceptsExplicitType,
  type AccountCategoryTypeSource,
} from '@/lib/constants/account-categories';
import { toDecimal } from '@/lib/finance/money';
import { classificationReviewKey } from './classification-review-key';

/** Name words that usually mean someone pays the money back or it is passed on. */
export const REIMBURSABLE_NAME =
  /\b(reimburs\w*|pass[\s-]?through|on behalf|paid back|titip\w*|talangan|(business|office|work) expenses?)\b/i;

/** A consumption category at or above this share of gross expense is worth a second look. */
export const HIGH_SHARE_PCT = 20;

export type CategoryReviewReason = 'name' | 'share';

export interface CategoryReview {
  id: string;
  name: string;
  reason: CategoryReviewReason;
  monthly_average: string;
  pct_of_gross_expense: string | null;
}

export interface OtherAccountSource {
  id: string;
  name: string;
  type: string;
  currency: Currency;
  balance: string;
  category: AccountCategoryTypeSource | null;
}

export interface AccountReview {
  id: string;
  name: string;
  currency: Currency;
  balance: string;
}

export interface ClassificationCheck {
  categories: CategoryReview[];
  accounts: AccountReview[];
}

function reviewReason(category: FireCategory): CategoryReviewReason | null {
  if (category.category_id === null || category.intent !== 'consumption') return null;
  if (REIMBURSABLE_NAME.test(category.name)) return 'name';
  const share = category.pct_of_gross_expense;
  return share !== null && toDecimal(share).gte(HIGH_SHARE_PCT) ? 'share' : null;
}

export interface ClassificationCheckOptions {
  /** Review keys (`classificationReviewKey`) of rows kept as they are. */
  reviewed?: ReadonlySet<string>;
  /** Categories that can still be edited; a deleted one with spend in the range is left out. */
  activeCategoryIds?: ReadonlySet<string>;
}

/**
 * Categories keep the summary's order (largest first). Accounts are those of type `other`
 * whose category takes an explicit type, so every listed row can be saved or kept.
 */
export function buildClassificationCheck(
  categories: readonly FireCategory[],
  accounts: readonly OtherAccountSource[],
  { reviewed = new Set(), activeCategoryIds }: ClassificationCheckOptions = {}
): ClassificationCheck {
  return {
    categories: categories.flatMap((category) => {
      const reason = reviewReason(category);
      return reason &&
        category.category_id &&
        (!activeCategoryIds || activeCategoryIds.has(category.category_id)) &&
        !reviewed.has(classificationReviewKey('category', category.category_id))
        ? [
            {
              id: category.category_id,
              name: category.name,
              reason,
              monthly_average: category.monthly_average,
              pct_of_gross_expense: category.pct_of_gross_expense,
            },
          ]
        : [];
    }),
    accounts: accounts
      .filter(
        (account) =>
          account.type === 'other' &&
          !reviewed.has(classificationReviewKey('account', account.id)) &&
          (account.category === null || categoryAcceptsExplicitType(account.category))
      )
      .map(({ id, name, currency, balance }) => ({ id, name, currency, balance })),
  };
}

export function hasClassificationWork(check: ClassificationCheck): boolean {
  return check.categories.length > 0 || check.accounts.length > 0;
}
