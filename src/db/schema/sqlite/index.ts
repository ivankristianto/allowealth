// Export all schema tables (order matters for dependencies)
export * from './workspaces';
export * from './workspace-meta';
export * from './workspace-invitations';
export * from './better-auth';
export * from './users';
export * from './user-meta';
export * from './sessions';
export * from './password-reset-tokens';
export * from './email-verification-tokens';
export * from './categories';
export * from './account-categories';
export * from './transactions';
export * from './recurring-templates';
export * from './recurring-occurrences';
export * from './accounts';
export * from './account-history';
export * from './account-update-reminders';
export * from './account-snapshots';
export * from './account-snapshot-items';
export * from './audit-logs';
export * from './budgets';
export * from './exchange-rates';
export * from './sinking-funds';
export * from './account-cashflows';
export * from './account-schedules';
export * from './oauth-accounts';
export * from './oauth-provider';
export * from './mcp-app-passwords';

// Export all relations (centralized to avoid circular imports)
export * from './relations';
