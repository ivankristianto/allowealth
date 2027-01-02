/**
 * Service singleton exports
 *
 * This module exports singleton instances of all services with the real database.
 * These are used in production code.
 *
 * For tests, use the service classes directly with injected mock databases:
 * ```ts
 * import { CategoryService } from '@/services/category.service';
 * const mockDb = createMockDatabase();
 * const service = new CategoryService(mockDb);
 * ```
 */

import { db } from '@/db';

import { CategoryService } from './category.service';
import { TransactionService } from './transaction.service';
import { AccountService } from './account.service';
import { AccountCategoryService } from './account-category.service';
import { BudgetService } from './budget.service';
import { DashboardService } from './dashboard.service';
import { UserService } from './user.service';
import { UserMetaService } from './user-meta.service';
import { ReportService } from './report.service';
import { RecurringTemplateService } from './recurring-template.service';
import { RecurringOccurrenceService } from './recurring-occurrence.service';
import { RecurringForecastService } from './recurring-forecast.service';
import { WorkspaceService } from './workspace.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import { WorkspaceInvitationService } from './workspace-invitation.service';
import { EmailService } from './email';
import { EmailVerificationService } from './email-verification.service';
import { SuperAdminService } from './super-admin.service';
import { DiagnosticsService } from './diagnostics.service';
import { AuditLogService } from './audit-log.service';
import { ExchangeRateService } from './exchange-rate.service';
import { FireSettingsService } from './fire-settings.service';
import { SinkingFundService } from './sinking-fund.service';
import { AccountBalanceHistoryService } from './account-balance-history.service';
import { AccountCashflowService } from './account-cashflow.service';
import { AnalyticsService } from './analytics.service';
import { ScheduleService } from './schedule.service';
import { TimeDepositService } from './time-deposit.service';
import { CreditCardBillService } from './credit-card-bill.service';
import { TransferService } from './transfer.service';

export * from './transaction.service';
export * from './category.service';
export * from './account.service';
export * from './account-category.service';
export * from './budget.service';
export * from './auth.service';
export * from './dashboard.service';
export * from './user.service';
export * from './user-meta.service';
export * from './report.service';
export * from './recurring-template.service';
export * from './recurring-occurrence.service';
export * from './recurring-forecast.service';
export * from './workspace.service';
export * from './workspace-meta.service';
export * from './workspace-invitation.service';
export * from './service-errors';
export * from './email';
export * from './email-verification.service';
export * from './super-admin.service';
export * from './diagnostics.service';
export * from './session-management.service';
export * from './audit-log.service';
export * from './security-activity.service';
export * from './exchange-rate.service';
export * from './fire-settings.service';
export * from './sinking-fund.service';
export * from './account-cashflow.service';
export * from './account-balance-history.service';
export * from './analytics.service';
export * from './schedule.service';
export * from './credit-card-bill.service';

export const categoryService = new CategoryService(db);
export const transactionService = new TransactionService(db);
export const accountService = new AccountService(db);
export const accountCategoryService = new AccountCategoryService(db);
export const budgetService = new BudgetService(db);
export const dashboardService = new DashboardService(db);
export const userService = new UserService(db);
export const userMetaService = new UserMetaService(db);
export const reportService = new ReportService(db);
export const recurringTemplateService = new RecurringTemplateService(db);
export const recurringOccurrenceService = new RecurringOccurrenceService(db, transactionService);
export const recurringForecastService = new RecurringForecastService(db);
export const workspaceService = new WorkspaceService(db);
export const workspaceMetaService = new WorkspaceMetaService(db);
export const workspaceInvitationService = new WorkspaceInvitationService(db);
export const emailService = new EmailService();
export const emailVerificationService = new EmailVerificationService(
  db,
  emailService,
  userMetaService
);
export const superAdminService = new SuperAdminService(db);
export const diagnosticsService = new DiagnosticsService(db);
export const auditLogService = new AuditLogService(db);
export const exchangeRateService = new ExchangeRateService(db);
export const fireSettingsService = new FireSettingsService(db);
export const sinkingFundService = new SinkingFundService(db);
export const accountCashflowService = new AccountCashflowService(db);
export const accountBalanceHistoryService = new AccountBalanceHistoryService(db);
export const analyticsService = new AnalyticsService(db);
export const scheduleService = new ScheduleService(db);
export const timeDepositService = new TimeDepositService(db, accountService, scheduleService);
export const creditCardBillService = new CreditCardBillService(db);
export const transferService = new TransferService(db);
