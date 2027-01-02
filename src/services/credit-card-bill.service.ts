import { receivedAmount } from '@/lib/finance/exchange';
import { and, eq, gt, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { type Database, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import type { Currency } from '@/lib/constants/currency';
import { cardBalanceOn, owedBeforeBills } from '@/lib/finance/card-balance';
import {
  buildCardStatement,
  firstBilledDay,
  type CardCharge,
  type CardPayment,
  type CardStatement,
  type CardTerms,
} from '@/lib/finance/card-cycles';
import { addDaysISO } from '@/lib/utils/date';
import type { PerfCollector } from '@/lib/perf';
import { trackQuery } from '@/lib/perf';
import { entriesNotInOpening } from './card-balance.service';
import { WorkspaceMetaService } from './workspace-meta.service';

export interface CardStatementSummary extends CardStatement {
  accountId: string;
  accountName: string;
  currency: Currency;
  terms: CardTerms;
  balanceRecordedOn: string | null;
}

export interface CardBillsResponse {
  todayIso: string;
  cards: CardStatementSummary[];
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export class CreditCardBillService {
  private meta: WorkspaceMetaService;

  constructor(private db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  async listStatements(workspaceId: string, perf?: PerfCollector): Promise<CardBillsResponse> {
    const todayIso = await this.meta.getWorkspaceToday(workspaceId);
    const accounts = this.schema.accounts;
    const cards = await trackQuery('CreditCardBillService.cards', perf, () =>
      this.typedDb
        .select({
          id: accounts.id,
          name: accounts.name,
          currency: accounts.currency,
          statementDay: accounts.statement_day,
          dueDay: accounts.due_day,
          billsFrom: accounts.card_bills_from,
          openingBalance: accounts.initial_balance,
          balanceRecordedOn: accounts.card_balance_as_of,
        })
        .from(accounts)
        .where(
          and(
            eq(accounts.workspace_id, workspaceId),
            eq(accounts.type, 'credit_card'),
            eq(accounts.status, 'active'),
            isNull(accounts.deleted_at),
            isNotNull(accounts.statement_day),
            isNotNull(accounts.due_day)
          )
        )
        .orderBy(accounts.name)
    );
    if (cards.length === 0) return { todayIso, cards: [] };

    const cardTerms = cards.map((card) => ({
      statementDay: card.statementDay!,
      dueDay: card.dueDay!,
    }));
    const firstDays = cards.map((card, index) =>
      firstBilledDay(todayIso, cardTerms[index]!, card.billsFrom ?? undefined)
    );
    const lastDayLeftOut = cards
      .map((card, index) => {
        const dayBefore = addDaysISO(firstDays[index]!, -1);
        if (card.balanceRecordedOn === null) return null;
        return card.balanceRecordedOn < dayBefore ? card.balanceRecordedOn : dayBefore;
      })
      .reduce((earliest, day) =>
        earliest === null || day === null ? null : day < earliest ? day : earliest
      );
    const cardIds = cards.map((card) => card.id);
    const answers = runTransaction(this.db, (dbTx) => entriesNotInOpening(dbTx, cardIds));
    const answeredIds = [...answers.values()].flatMap((ids) => [...ids]);
    const tx = this.schema.transactions;
    const rows = await trackQuery('CreditCardBillService.activity', perf, () =>
      this.typedDb
        .select({
          id: tx.id,
          type: tx.type,
          amount: tx.amount,
          date: tx.transaction_date,
          accountId: tx.account_id,
          toAccountId: tx.to_account_id,
          toAmount: tx.to_amount,
          cardStatementDate: tx.card_statement_date,
        })
        .from(tx)
        .where(
          and(
            eq(tx.workspace_id, workspaceId),
            isNull(tx.deleted_at),
            lastDayLeftOut === null
              ? undefined
              : or(
                  gt(tx.transaction_date, new Date(`${lastDayLeftOut}T23:59:59.999Z`)),
                  inArray(tx.id, answeredIds)
                ),
            or(inArray(tx.account_id, cardIds), inArray(tx.to_account_id, cardIds))
          )
        )
    );

    const ledger = rows.map((row) => ({ ...row, date: isoDay(row.date) }));

    return {
      todayIso,
      cards: cards.map((card, index) => {
        const terms = cardTerms[index]!;
        const opening = {
          accountId: card.id,
          openingBalance: card.openingBalance ?? '0',
          asOf: card.balanceRecordedOn,
          notInOpening: answers.get(card.id),
        };
        const charges: CardCharge[] = [];
        const payments: CardPayment[] = [];
        for (const row of ledger) {
          const { date } = row;
          if (row.type === 'transfer' && row.toAccountId === card.id) {
            if (row.accountId === card.id) continue;
            payments.push({
              date,
              amount: receivedAmount({ amount: row.amount, to_amount: row.toAmount }),
              statementDate: row.cardStatementDate,
            });
          } else if (row.accountId === card.id) {
            charges.push({
              date,
              amount: row.amount,
              kind: row.type === 'income' ? 'credit' : 'charge',
            });
          }
        }
        return {
          accountId: card.id,
          accountName: card.name,
          currency: card.currency as Currency,
          terms,
          balanceRecordedOn: card.balanceRecordedOn,
          ...buildCardStatement({
            terms,
            todayIso,
            charges,
            payments,
            owedBefore: owedBeforeBills(opening, ledger, firstDays[index]!),
            owedNow: cardBalanceOn(opening, ledger),
            billsFrom: card.billsFrom ?? undefined,
          }),
        };
      }),
    };
  }
}
