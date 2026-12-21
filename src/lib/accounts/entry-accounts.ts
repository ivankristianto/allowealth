import type { AccountClass } from '@/lib/types/account';

export type EntryType = 'expense' | 'income';

interface ClassedAccount {
  type: string;
  account_class: AccountClass | string;
}

export function entryTypesFor(account: ClassedAccount): EntryType[] {
  if (account.account_class === 'liquid') return ['expense', 'income'];
  if (account.type === 'credit_card') return ['expense'];
  return [];
}

export function accountsForEntry<T extends ClassedAccount>(
  accounts: T[],
  entryType: EntryType
): T[] {
  return accounts.filter((account) => entryTypesFor(account).includes(entryType));
}
