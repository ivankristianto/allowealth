import type { AccountType } from '@/lib/types/account';
import type { AssetClass } from '@/lib/contracts/fire-analytics';

export type AccountAssetClass = AssetClass | 'debt';

/** Cash, bank and e-wallet accounts are one asset class; every other type is its own. */
export const ASSET_CLASS_BY_ACCOUNT_TYPE: Record<AccountType, AccountAssetClass> = {
  cash: 'cash',
  bank_account: 'cash',
  e_wallet: 'cash',
  bond: 'bond',
  mutual_fund: 'mutual_fund',
  stock: 'stock',
  gold: 'gold',
  crypto: 'crypto',
  insurance_cash_value: 'insurance_cash_value',
  retirement: 'retirement',
  other: 'other',
  credit_card: 'debt',
  loan: 'debt',
};

export function assetClassOf(type: AccountType): AccountAssetClass {
  return ASSET_CLASS_BY_ACCOUNT_TYPE[type];
}
