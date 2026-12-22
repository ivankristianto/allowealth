import type { AccountType } from '@/lib/types/account';

export interface DefaultAccountCategory {
  name: string;
  description: string;
  isLiability: boolean;
  sortOrder: number;
  legacyType: AccountType;
  iconType?: AccountType;
}

export const DEFAULT_ACCOUNT_CATEGORIES: DefaultAccountCategory[] = [
  {
    name: 'Bank Account',
    description: 'Checking and savings accounts',
    isLiability: false,
    sortOrder: 1,
    legacyType: 'bank_account',
  },
  {
    name: 'Time Deposit',
    description: 'Fixed-term bank deposits',
    isLiability: false,
    sortOrder: 2,
    legacyType: 'time_deposit',
  },
  {
    name: 'E-Wallet',
    description: 'Digital wallets (GoPay, OVO, etc.)',
    isLiability: false,
    sortOrder: 3,
    legacyType: 'e_wallet',
  },
  {
    name: 'Mutual Fund',
    description: 'Investment funds',
    isLiability: false,
    sortOrder: 4,
    legacyType: 'mutual_fund',
  },
  {
    name: 'Bond',
    description: 'Government and corporate bonds',
    isLiability: false,
    sortOrder: 5,
    legacyType: 'bond',
  },
  {
    name: 'Crypto',
    description: 'Cryptocurrencies',
    isLiability: false,
    sortOrder: 6,
    legacyType: 'crypto',
  },
  {
    name: 'Stock',
    description: 'Stocks',
    isLiability: false,
    sortOrder: 7,
    legacyType: 'stock',
  },
  {
    name: 'Other',
    description: 'Miscellaneous',
    isLiability: false,
    sortOrder: 8,
    legacyType: 'other',
  },
  {
    name: 'Commodities & Precious Metals',
    description: 'Gold, silver, and commodities',
    isLiability: false,
    sortOrder: 9,
    legacyType: 'other',
    iconType: 'gold',
  },
  {
    name: 'Credit Card',
    description: 'Credit card balances',
    isLiability: true,
    sortOrder: 10,
    legacyType: 'credit_card',
  },
  {
    name: 'Loan',
    description: 'Loans and mortgages',
    isLiability: true,
    sortOrder: 11,
    legacyType: 'loan',
  },
];

/** Default category name → its account type. Names are unique. */
export const DEFAULT_TYPE_BY_CATEGORY_NAME: ReadonlyMap<string, AccountType> = new Map(
  DEFAULT_ACCOUNT_CATEGORIES.map((category) => [category.name, category.legacyType])
);

export const ICON_TYPE_BY_DEFAULT_CATEGORY_NAME: ReadonlyMap<string, AccountType> = new Map(
  DEFAULT_ACCOUNT_CATEGORIES.flatMap((category) =>
    category.iconType ? [[category.name, category.iconType] as const] : []
  )
);

/**
 * Account type → the default category an account of that type is filed under.
 *
 * Several categories can share a type ('Other' and 'Commodities & Precious
 * Metals' are both 'other'), so the FIRST category declaring a type wins. A
 * plain `new Map(entries)` keeps the last one and files every 'other' account
 * under Commodities.
 */
export const DEFAULT_CATEGORY_NAME_BY_TYPE: ReadonlyMap<AccountType, string> = (() => {
  const byType = new Map<AccountType, string>();
  for (const category of DEFAULT_ACCOUNT_CATEGORIES) {
    if (!byType.has(category.legacyType)) byType.set(category.legacyType, category.name);
  }
  return byType;
})();

/** Types a caller may set next to a category, because no default category stands for them. */
export const EXPLICIT_ACCOUNT_TYPES = [
  'gold',
  'insurance_cash_value',
  'retirement',
] as const satisfies readonly AccountType[];
export type ExplicitAccountType = (typeof EXPLICIT_ACCOUNT_TYPES)[number];

export function isExplicitAccountType(type: unknown): type is ExplicitAccountType {
  return (EXPLICIT_ACCOUNT_TYPES as readonly unknown[]).includes(type);
}

export interface AccountCategoryTypeSource {
  name: string;
  is_system: boolean;
  is_liability: boolean;
}

export function deriveAccountTypeFromCategory(category: AccountCategoryTypeSource): AccountType {
  return category.is_system
    ? (DEFAULT_TYPE_BY_CATEGORY_NAME.get(category.name) ?? 'other')
    : 'other';
}

/** True for an asset category with no type of its own, where an explicit type can refine `other`. */
export function categoryAcceptsExplicitType(category: AccountCategoryTypeSource): boolean {
  return !category.is_liability && deriveAccountTypeFromCategory(category) === 'other';
}

/**
 * The type to store for an account filed under `category`, or null when `requested` contradicts it.
 * `other` clears an explicit type; any other non-explicit `requested` is ignored and `current` kept.
 */
export function resolveAccountTypeForCategory(
  category: AccountCategoryTypeSource,
  requested?: AccountType,
  current?: AccountType
): AccountType | null {
  const acceptsExplicit = categoryAcceptsExplicitType(category);
  if (isExplicitAccountType(requested)) return acceptsExplicit ? requested : null;
  if (requested === 'other') return deriveAccountTypeFromCategory(category);
  if (isExplicitAccountType(current) && acceptsExplicit) return current;
  return deriveAccountTypeFromCategory(category);
}

export const ACCOUNT_TYPE_CATEGORY_MISMATCH = 'ACCOUNT_TYPE_CATEGORY_MISMATCH';
export const ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE =
  'This account type can only be set on an asset category without a type of its own';
