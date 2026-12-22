import type { AccountType } from '@/lib/types/account';
import { SEEDER_CONFIG } from '../config';
import type { BaseScale } from '../lib/amounts';

export interface AccountSeed {
  name: string;
  type: AccountType;
  balance: number;
  currency: string;
  is_cash_account?: boolean;
  credit_limit?: number;
  baseScale?: BaseScale;
  initialBalance?: number;
  customCategory?: string;
  statementDay?: number;
  dueDay?: number;
}

export const CURRENT_ACCOUNT_NAME = 'BCA - 2332';
export const SECONDARY_ACCOUNT_NAME = 'DBS - 5521';
export const BILLED_CARD_NAME = 'BCA Credit Card';

export const CUSTOM_ACCOUNT_CATEGORIES = [
  {
    name: 'Education Fund',
    description: 'Savings set aside for school fees',
    isLiability: false,
  },
];

// Payment accounts (used for day-to-day spending and settlement)
export const getPaymentAccounts = (): AccountSeed[] => [
  {
    name: 'Cash',
    type: 'cash',
    balance: 1_500_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: true,
  },
  {
    name: CURRENT_ACCOUNT_NAME,
    type: 'bank_account',
    balance: 18_500_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: true,
  },
  {
    name: BILLED_CARD_NAME,
    type: 'credit_card',
    balance: 6_200_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: false,
    credit_limit: 60_000_000,
    statementDay: 17,
    dueDay: 5,
  },
  {
    name: 'Mandiri Credit Card',
    type: 'credit_card',
    balance: 2_400_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: false,
    credit_limit: 35_000_000,
  },
  {
    name: 'GoPay',
    type: 'e_wallet',
    balance: 750_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: true,
  },
  {
    name: 'OVO',
    type: 'e_wallet',
    balance: 550_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    is_cash_account: true,
  },
];

export const getLoanAccounts = (): AccountSeed[] => [
  {
    name: 'Home Mortgage - BSD',
    type: 'loan',
    balance: 425_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Car Loan - Innova',
    type: 'loan',
    balance: 82_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
];

// Savings and investment accounts
export const getAccountTypes = (): AccountSeed[] => [
  {
    name: 'Jenius - 8812',
    type: 'bank_account',
    balance: 45_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'CIMB - 4410',
    type: 'bank_account',
    balance: 26_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
    customCategory: 'Education Fund',
  },
  {
    name: 'BCA Deposit - 9912',
    type: 'time_deposit',
    balance: 120_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Mandiri Deposit - 1122',
    type: 'time_deposit',
    balance: 50_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'BNI Deposit - 3307',
    type: 'time_deposit',
    balance: 25_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'SBR012 Bond',
    type: 'bond',
    balance: 78_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'ORI023 Bond',
    type: 'bond',
    balance: 20_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'SR018 Sukuk',
    type: 'bond',
    balance: 15_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Dividend Portfolio',
    type: 'stock',
    balance: 68_000_000,
    initialBalance: 52_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Sucorinvest Money Market Fund',
    type: 'mutual_fund',
    balance: 41_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Schroder Dana Prestasi',
    type: 'mutual_fund',
    balance: 25_000_000,
    initialBalance: 20_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: 'Batavia Dana Kas Maxima',
    type: 'mutual_fund',
    balance: 15_000_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
  {
    name: SECONDARY_ACCOUNT_NAME,
    type: 'bank_account',
    balance: 4_500,
    currency: SEEDER_CONFIG.SECONDARY_CURRENCY,
    baseScale: 'secondary',
  },
  {
    name: 'Antam Gold 10g',
    type: 'other',
    balance: 14_500_000,
    currency: SEEDER_CONFIG.PRIMARY_CURRENCY,
  },
];
