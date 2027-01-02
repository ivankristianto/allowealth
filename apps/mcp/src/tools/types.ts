import type { TransactionService } from '@/services/transaction.service';
import type { BudgetService } from '@/services/budget.service';
import type { AccountService } from '@/services/account.service';
import type { DashboardService } from '@/services/dashboard.service';
import type { CategoryService } from '@/services/category.service';
import type { ScheduleService } from '@/services/schedule.service';
import type { AnalyticsService } from '@/services/analytics.service';
import type { ExchangeRateService } from '@/services/exchange-rate.service';
import type { McpAppPasswordService } from '@/services/mcp-app-password.service';
import type { McpAuthContext } from '@/lib/mcp-auth';
import type { TokenRateLimit } from '@/lib/token-rate-limit';

export interface ToolContext {
  auth: McpAuthContext;
  /** The limit this transport applies to the token, or null where none applies (stdio). */
  rateLimit: TokenRateLimit | null;
  services: {
    transaction: TransactionService;
    budget: BudgetService;
    account: AccountService;
    dashboard: DashboardService;
    category: CategoryService;
    analytics: AnalyticsService;
    schedule: Pick<ScheduleService, 'bondTerms'>;
    exchangeRate: ExchangeRateService;
    appPassword: Pick<McpAppPasswordService, 'findForUser'>;
  };
}
