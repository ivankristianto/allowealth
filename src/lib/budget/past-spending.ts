import type { Currency } from '@/lib/constants/currency';
import { getMonthName } from '@/lib/utils/date';
import { decimalAverage, decimalIsNegative } from '@/lib/utils/decimal';
import type { PastMonthSpending } from '@/services/budget.service';
import { formatBudgetMoney } from './ledger';

export interface PastSpendingChoice {
  label: string;
  amount: string;
  text: string;
}

const spentIn = (month: PastMonthSpending, categoryId: string) =>
  month.byCategory[categoryId] ?? '0';

export function getPastSpendingChoices(
  months: PastMonthSpending[],
  categoryId: string,
  currency: Currency
): PastSpendingChoice[] {
  const choices = months.map((month) => ({
    label: getMonthName(month.month),
    amount: spentIn(month, categoryId),
  }));
  if (choices.length > 1) {
    choices.unshift({
      label: `Average of ${choices.length} months`,
      amount: decimalAverage(
        choices.map(({ amount }) => amount),
        0
      ),
    });
  }
  return choices
    .filter(({ amount }) => !decimalIsNegative(amount))
    .map((choice) => ({ ...choice, text: formatBudgetMoney(choice.amount, currency) }));
}

export function getLastMonthSpending(
  months: PastMonthSpending[],
  categoryId: string,
  currency: Currency
): string | null {
  const [lastMonth] = months;
  return lastMonth ? formatBudgetMoney(spentIn(lastMonth, categoryId), currency) : null;
}
