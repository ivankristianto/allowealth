import { SETTINGS_INDEX_PATH } from '@/lib/settings/sections';

export const USER_MENU = [
  {
    label: undefined,
    items: [
      { href: '/dashboard', label: 'Dashboard' },
      { href: SETTINGS_INDEX_PATH, label: 'Settings' },
    ],
  },
  {
    label: 'Track',
    items: [
      { href: '/transactions', label: 'Transactions' },
      { href: '/recurring', label: 'Recurring' },
      { href: '/accounts', label: 'Accounts' },
    ],
  },
  {
    label: 'Plan',
    items: [
      { href: '/budget', label: 'Budget' },
      { href: '/forecast', label: 'Forecast' },
      { href: '/schedule', label: 'Schedule' },
    ],
  },
  {
    label: 'Analyze',
    items: [
      { href: '/reports', label: 'Reports' },
      { href: '/calculators', label: 'Calculators' },
    ],
  },
] as const;

export const ADMIN_MENU = [
  { href: '/admin', label: 'Dashboard', ariaLabel: 'Admin Dashboard' },
  { href: '/admin/workspaces', label: 'Workspaces', ariaLabel: 'Workspaces' },
  { href: '/admin/users', label: 'Users', ariaLabel: 'Users' },
  { href: '/admin/audit-logs', label: 'Audit Logs', ariaLabel: 'Audit Logs' },
  { href: '/admin/diagnostics', label: 'Diagnostics', ariaLabel: 'Diagnostics' },
  { href: SETTINGS_INDEX_PATH, label: 'Settings', ariaLabel: 'Settings' },
] as const;

export type UserMenuHref = (typeof USER_MENU)[number]['items'][number]['href'];
export type AdminMenuHref = (typeof ADMIN_MENU)[number]['href'];
