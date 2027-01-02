import type { UpcomingCardBill } from '@/lib/recurring/card-bills';

export type PrimaryAccountAction = 'pay' | 'update';

export interface AccountRowActions {
  primary: PrimaryAccountAction;
  payBill: UpcomingCardBill | null;
  statementDay: string;
  dueDay: string;
}

export function primaryAccountAction(type: string): PrimaryAccountAction {
  return type === 'credit_card' ? 'pay' : 'update';
}

export function billToPayByCard(bills: UpcomingCardBill[]): Record<string, UpcomingCardBill> {
  const byCard: Record<string, UpcomingCardBill> = {};
  for (const bill of bills) {
    const current = byCard[bill.accountId];
    if (!current || bill.dueDate < current.dueDate) byCard[bill.accountId] = bill;
  }
  return byCard;
}

export function accountRowActions(
  type: string,
  payBill: UpcomingCardBill | null,
  days: { statementDay?: number | null; dueDay?: number | null }
): AccountRowActions {
  const primary = primaryAccountAction(type);
  return {
    primary,
    payBill: primary === 'pay' ? payBill : null,
    statementDay: days.statementDay == null ? '' : String(days.statementDay),
    dueDay: days.dueDay == null ? '' : String(days.dueDay),
  };
}
