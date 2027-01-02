import type { Currency } from '@/lib/constants/currency';
import type { CardBillStatus } from '@/lib/finance/card-cycles';
import { monthOfDate } from '@/lib/finance/months';
import type { CardStatementSummary } from '@/services/credit-card-bill.service';

export interface UpcomingCardBill {
  accountId: string;
  accountName: string;
  currency: Currency;
  statementDate: string;
  dueDate: string;
  total: string;
  paid: string;
  remaining: string;
  status: Exclude<CardBillStatus, 'paid'>;
  balanceRecordedOn: string | null;
}

export interface CardCycleOverview {
  accountId: string;
  accountName: string;
  currency: Currency;
  openStatementDate: string;
  openDueDate: string;
  spentSoFar: string;
  paidSoFar: string;
  unpaid: UpcomingCardBill[];
}

export function unpaidCardBills(cards: CardStatementSummary[]): UpcomingCardBill[] {
  return cards
    .flatMap((card) =>
      card.bills.flatMap((bill): UpcomingCardBill[] =>
        bill.status === 'paid'
          ? []
          : [
              {
                accountId: card.accountId,
                accountName: card.accountName,
                currency: card.currency,
                statementDate: bill.statementDate,
                dueDate: bill.dueDate,
                total: bill.total,
                paid: bill.paid,
                remaining: bill.remaining,
                status: bill.status,
                balanceRecordedOn: card.balanceRecordedOn,
              },
            ]
      )
    )
    .sort(
      (a, b) => a.dueDate.localeCompare(b.dueDate) || a.accountName.localeCompare(b.accountName)
    );
}

export function cardBillsDueIn(bills: UpcomingCardBill[], month: string): UpcomingCardBill[] {
  return bills.filter((bill) => monthOfDate(bill.dueDate) === month);
}

export function cardBillsForQueue(
  bills: UpcomingCardBill[],
  month: string,
  todayIso: string
): UpcomingCardBill[] {
  const isCurrentMonth = month === monthOfDate(todayIso);
  return bills.filter(
    (bill) =>
      monthOfDate(bill.dueDate) === month || (isCurrentMonth && bill.dueDate < `${month}-01`)
  );
}

export function cardCycleOverview(cards: CardStatementSummary[]): CardCycleOverview[] {
  const unpaid = unpaidCardBills(cards);
  return cards.map((card) => ({
    accountId: card.accountId,
    accountName: card.accountName,
    currency: card.currency,
    openStatementDate: card.openCycle.statementDate,
    openDueDate: card.openCycle.dueDate,
    spentSoFar: card.openCycle.total,
    paidSoFar: card.openCycle.paid,
    unpaid: unpaid.filter((bill) => bill.accountId === card.accountId),
  }));
}
