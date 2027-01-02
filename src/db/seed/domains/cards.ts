import Decimal from 'decimal.js';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, transactions } from '@/db/schema';
import { CARD_BILL_LOOKBACK_CYCLES, closedCycles } from '@/lib/finance/card-cycles';
import { SEEDER_CONFIG } from '../config';
import { BILLED_CARD_NAME, CURRENT_ACCOUNT_NAME } from '../data/accounts';
import { amt } from '../lib/amounts';
import { isAfterAnchor, utcDay } from '../lib/dates';
import { anchorIso, seedId } from '../lib/run';

const PAY_DAYS_BEFORE_DUE = 2;
const LATEST_BILL_SHARE_PAID = 0.4;
const LATEST_BILL_PAID_DAYS_AFTER_STATEMENT = 3;

function shiftDays(isoDate: string, days: number): Date {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  return utcDay(year, month, day + days);
}

export async function seedCardBillPayments(
  workspaceId: string,
  userId: string,
  accountMap: Map<string, string>
): Promise<number> {
  const cardId = accountMap.get(BILLED_CARD_NAME);
  const payFromId = accountMap.get(CURRENT_ACCOUNT_NAME);
  if (!cardId || !payFromId) return 0;

  const [card] = await db
    .select({
      statementDay: accounts.statement_day,
      dueDay: accounts.due_day,
      billsFrom: accounts.card_bills_from,
    })
    .from(accounts)
    .where(eq(accounts.id, cardId));
  if (!card?.statementDay || !card.dueDay) return 0;

  const terms = { statementDay: card.statementDay, dueDay: card.dueDay };
  const cycles = closedCycles(anchorIso(), terms, CARD_BILL_LOOKBACK_CYCLES).filter(
    (cycle) => cycle.statementDate >= (card.billsFrom ?? '')
  );
  const activity = await db
    .select({
      type: transactions.type,
      amount: transactions.amount,
      date: transactions.transaction_date,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.account_id, cardId),
        eq(transactions.workspace_id, workspaceId),
        isNull(transactions.deleted_at)
      )
    );

  let count = 0;
  for (const [index, cycle] of cycles.entries()) {
    const total = activity
      .filter((row) => row.type !== 'transfer')
      .filter((row) => {
        const day = row.date.toISOString().slice(0, 10);
        return day >= cycle.startDate && day <= cycle.statementDate;
      })
      .reduce(
        (sum, row) => (row.type === 'expense' ? sum.plus(row.amount) : sum.minus(row.amount)),
        new Decimal(0)
      );
    if (total.lte(0)) continue;

    const isLatest = index === cycles.length - 1;
    const paidOn = isLatest
      ? shiftDays(cycle.statementDate, LATEST_BILL_PAID_DAYS_AFTER_STATEMENT)
      : shiftDays(cycle.dueDate, -PAY_DAYS_BEFORE_DUE);
    if (isAfterAnchor(paidOn)) continue;
    const paid = isLatest ? total.times(LATEST_BILL_SHARE_PAID) : total;

    await db.insert(transactions).values({
      id: seedId(),
      workspace_id: workspaceId,
      created_by_user_id: userId,
      account_id: payFromId,
      to_account_id: cardId,
      type: 'transfer',
      amount: amt(paid.toNumber(), SEEDER_CONFIG.PRIMARY_CURRENCY),
      currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
      description: 'Credit Card Payment',
      card_statement_date: cycle.statementDate,
      transaction_date: paidOn,
      created_at: paidOn,
      updated_at: paidOn,
    });
    count++;
  }

  return count;
}
