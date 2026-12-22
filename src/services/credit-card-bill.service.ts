import { receivedAmount } from '@/lib/finance/exchange';
import { and, eq, gte, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { type Database, type IDatabase, getActiveSchema } from '@/db';
import type { Currency } from '@/lib/constants/currency';
import {
  CARD_BILL_LOOKBACK_CYCLES,
  buildCardStatement,
  closedCycles,
  type CardCharge,
  type CardPayment,
  type CardStatement,
  type CardTerms,
} from '@/lib/finance/card-cycles';
import type { PerfCollector } from '@/lib/perf';
import { trackQuery } from '@/lib/perf';
import { WorkspaceMetaService } from './workspace-meta.service';

export interface CardStatementSummary extends CardStatement {
  accountId: string;
  accountName: string;
  currency: Currency;
  terms: CardTerms;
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

    const windowStart = cards
      .map(
        (card) =>
          closedCycles(
            todayIso,
            { statementDay: card.statementDay!, dueDay: card.dueDay! },
            CARD_BILL_LOOKBACK_CYCLES
          )[0]!.startDate
      )
      .sort()[0]!;
    const cardIds = cards.map((card) => card.id);
    const tx = this.schema.transactions;
    const rows = await trackQuery('CreditCardBillService.activity', perf, () =>
      this.typedDb
        .select({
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
            gte(tx.transaction_date, new Date(`${windowStart}T00:00:00.000Z`)),
            or(inArray(tx.account_id, cardIds), inArray(tx.to_account_id, cardIds))
          )
        )
    );

    return {
      todayIso,
      cards: cards.map((card) => {
        const terms = { statementDay: card.statementDay!, dueDay: card.dueDay! };
        const charges: CardCharge[] = [];
        const payments: CardPayment[] = [];
        for (const row of rows) {
          const date = isoDay(row.date);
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
          ...buildCardStatement({
            terms,
            todayIso,
            charges,
            payments,
            billsFrom: card.billsFrom ?? undefined,
          }),
        };
      }),
    };
  }
}
