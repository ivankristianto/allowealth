import type { Currency } from '@/lib/constants/currency';
import {
  calculateAccountAllocation,
  calculateAccountTotalsByCurrency,
  calculateDebtTotalsByCurrency,
} from '@/lib/utils/account';
import { accountService, workspaceMetaService } from '@/services';

export async function loadOverviewWealth(workspaceId: string, currency: Currency) {
  const [allAccounts, timeZone] = await Promise.all([
    accountService.findAll(workspaceId),
    workspaceMetaService.getTimezone(workspaceId),
  ]);
  const accounts = allAccounts.filter((account) => account.currency === currency);
  const latestUpdate = accounts.reduce<Date | null>((latest, account) => {
    const updated = new Date(account.last_updated);
    return !latest || updated > latest ? updated : latest;
  }, null);

  return {
    currency,
    accountTotals: calculateAccountTotalsByCurrency(accounts, [currency]),
    debtTotals: calculateDebtTotalsByCurrency(accounts, [currency]),
    distribution: calculateAccountAllocation(accounts, currency),
    latestUpdate,
    timeZone,
  };
}
