import { formatExactCurrency } from '@/lib/formatting/currency';
import type { UpcomingCardBill } from './card-bills';

const shortDate = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

export function cardBillView(bill: UpcomingCardBill) {
  const statementLabel = shortDate(bill.statementDate);
  return {
    title: `${bill.accountName} bill`,
    details: `Card bill · statement ${statementLabel}`,
    dueLabel: shortDate(bill.dueDate),
    statementLabel,
    remaining: formatExactCurrency(bill.remaining, bill.currency),
    paidNote:
      bill.status === 'partial'
        ? `${formatExactCurrency(bill.paid, bill.currency)} of ${formatExactCurrency(bill.total, bill.currency)} paid`
        : null,
    payLabel: `Pay ${bill.accountName} bill for the statement of ${statementLabel}`,
  };
}
