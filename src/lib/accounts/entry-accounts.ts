import type { AccountClass } from '@/lib/types/account';

export type EntryType = 'expense' | 'income';

export type ListedEntryType = EntryType | 'recurring-income';

interface ClassedAccount {
  type: string;
  account_class: AccountClass | string;
}

export function entryTypesFor(account: ClassedAccount): EntryType[] {
  if (account.account_class === 'liquid') return ['expense', 'income'];
  if (account.type === 'credit_card') return ['expense'];
  return [];
}

export function takesRefunds(account: ClassedAccount): boolean {
  return account.type === 'credit_card';
}

export function listedEntryTypesFor(account: ClassedAccount): ListedEntryType[] {
  const entryTypes = entryTypesFor(account);
  if (takesRefunds(account)) return [...entryTypes, 'income'];
  return entryTypes.includes('income') ? [...entryTypes, 'recurring-income'] : entryTypes;
}

export function accountsForEntry<T extends ClassedAccount>(
  accounts: T[],
  entryType: EntryType
): T[] {
  return accounts.filter((account) => entryTypesFor(account).includes(entryType));
}
