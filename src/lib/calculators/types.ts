export interface GrowthYear {
  year: number;
  months: number;
  opening: string;
  contributed: string;
  interest: string;
  closing: string;
}

export interface CompoundInput {
  principal: string;
  annualRate: string;
  months: number;
  digits?: number;
  compounding: 'monthly' | 'quarterly' | 'yearly';
  contribution?: {
    amount: string;
    frequency: 'monthly' | 'yearly';
    timing: 'start' | 'end';
  };
}

export interface CompoundResult {
  finalBalance: string;
  totalContributed: string;
  totalInterest: string;
  yearly: GrowthYear[];
}

export interface LoanInput {
  amount: string;
  months: number;
  digits?: number;
  method: 'annuity' | 'flat';
  ratePeriods: { months: number; annualRate: string }[];
  extraMonthly?: string;
  extraPayments?: { month: number; amount: string }[];
}

interface LoanRow {
  opening: string;
  principal: string;
  interest: string;
  extra: string;
  payment: string;
  closing: string;
}

interface LoanSchedule {
  payments: { startMonth: number; payment: string }[];
  totalPaid: string;
  totalInterest: string;
  payoffMonth: number;
  monthly: (LoanRow & { month: number })[];
  yearly: (LoanRow & { year: number; months: number })[];
}

export interface LoanResult extends LoanSchedule {
  baseline: LoanSchedule;
  monthsSaved: number;
  interestSaved: string;
}

export type SavingsInput = {
  target: string;
  saved: string;
  annualRate: string;
  digits?: number;
} & ({ months: number; monthlyAmount?: never } | { monthlyAmount: string; months?: never });

export interface SavingsResult {
  status: 'already-reached' | 'never' | 'within-month' | 'reached' | 'beyond-limit';
  months: number | null;
  monthlyAmount: string;
  finalBalance: string;
  totalContributed: string;
  growth: string;
  yearly: GrowthYear[];
}
