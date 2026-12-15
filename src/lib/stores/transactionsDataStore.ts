/**
 * Transactions Data Store
 *
 * Nano Store for managing transaction data and loading state.
 * Works with SSR hydration - initial data comes from server, then client takes over.
 */

import { atom, map } from 'nanostores';
import type { TransactionOutput } from '@/lib/types/transaction';

export interface Category {
  id: string;
  name: string;
  type: string;
}

export interface AvailableMonth {
  key: string; // MM-YYYY format (e.g., "01-2026")
  label: string; // "January 2026" format
}

export interface PaginationState {
  total: number;
  limit: number;
  offset: number;
  page: number;
  totalPages: number;
}

export interface SummaryState {
  income: number;
  expenses: number;
  transactionCount: number;
  periodLabel?: string;
}

export interface TransactionsState {
  transactions: TransactionOutput[];
  pagination: PaginationState;
  summary: SummaryState;
  loading: boolean;
  error: string | null;
  categories: Category[];
  availableMonths: AvailableMonth[];
  currency: Currency;
}

// Initial state
const initialState: TransactionsState = {
  transactions: [],
  pagination: {
    total: 0,
    limit: 50,
    offset: 0,
    page: 1,
    totalPages: 0,
  },
  summary: {
    income: 0,
    expenses: 0,
    transactionCount: 0,
  },
  loading: false,
  error: null,
  categories: [],
  availableMonths: [],
  currency: 'IDR',
};

// Main data store
export const transactionsDataStore = map<TransactionsState>(initialState);

// Loading state atom for quick checks
export const isLoading = atom<boolean>(false);

// Sync loading state
isLoading.subscribe((value) => {
  transactionsDataStore.setKey('loading', value);
});

/**
 * Initialize store from SSR data
 */
export function initializeFromSSR(data: {
  transactions: TransactionOutput[];
  pagination: PaginationState;
  summary: SummaryState;
  categories: Category[];
  availableMonths: AvailableMonth[];
  currency: Currency;
}): void {
  transactionsDataStore.set({
    transactions: data.transactions,
    pagination: data.pagination,
    summary: data.summary,
    loading: false,
    error: null,
    categories: data.categories,
    availableMonths: data.availableMonths,
    currency: data.currency,
  });
}

/**
 * Set loading state
 */
export function setLoading(loading: boolean): void {
  isLoading.set(loading);
}

/**
 * Set error state
 */
export function setError(error: string | null): void {
  transactionsDataStore.setKey('error', error);
  if (error) {
    setLoading(false);
  }
}

/**
 * Remove a transaction from the store (optimistic update)
 */
export function removeTransaction(id: string): void {
  const current = transactionsDataStore.get();
  const transaction = current.transactions.find((t) => t.id === id);

  if (!transaction) return;

  const amount = parseFloat(transaction.amount);
  const newTransactions = current.transactions.filter((t) => t.id !== id);

  // Update summary
  const newSummary = { ...current.summary };
  if (transaction.type === 'income') {
    newSummary.income -= amount;
  } else {
    newSummary.expenses -= Math.abs(amount);
    newSummary.transactionCount--;
  }

  // Update pagination
  const newPagination = {
    ...current.pagination,
    total: current.pagination.total - 1,
    totalPages: Math.ceil((current.pagination.total - 1) / current.pagination.limit),
  };

  transactionsDataStore.set({
    ...current,
    transactions: newTransactions,
    summary: newSummary,
    pagination: newPagination,
  });
}

/**
 * Get current state
 */
export function getState(): TransactionsState {
  return transactionsDataStore.get();
}

/**
 * Clear error state
 */
export function clearError(): void {
  transactionsDataStore.setKey('error', null);
}
