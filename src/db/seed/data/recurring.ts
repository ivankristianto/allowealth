export interface AnchorOffset {
  months: number;
  day: number;
}

export interface RecurringTemplateSeed {
  name: string;
  type: 'expense' | 'income';
  amount: string;
  dayOfMonth: number;
  category: string;
  account: string;
  frequency?: 'weekly' | 'monthly';
  intervalCount?: number;
  start: AnchorOffset;
  end?: AnchorOffset;
  totalOccurrences?: number;
  isInstallment?: boolean;
  installmentLabel?: string;
  startingOccurrenceNumber?: number;
  description?: string;
  status?: 'active' | 'paused' | 'completed' | 'cancelled';
  leavePastUnpaid?: boolean;
  pausedSince?: AnchorOffset;
}

export const RECURRING_TEMPLATE_DATA: RecurringTemplateSeed[] = [
  {
    name: 'Home Mortgage',
    type: 'expense',
    amount: '8800000',
    dayOfMonth: 3,
    category: 'Installment Debt',
    account: 'BCA - 2332',
    totalOccurrences: 180,
    start: { months: -24, day: 1 },
  },
  {
    name: 'Netflix Family',
    type: 'expense',
    amount: '199000',
    dayOfMonth: 15,
    category: 'Entertainment',
    account: 'BCA Credit Card',
    totalOccurrences: 12,
    start: { months: -6, day: 1 },
    leavePastUnpaid: true,
  },
  {
    name: 'Family Gadget Installment',
    type: 'expense',
    amount: '1450000',
    dayOfMonth: 18,
    category: 'Installment Debt',
    account: 'BCA Credit Card',
    totalOccurrences: 12,
    isInstallment: true,
    installmentLabel: 'Installment',
    startingOccurrenceNumber: 5,
    start: { months: -3, day: 1 },
  },
  {
    name: 'Kids Swimming Class',
    type: 'expense',
    amount: '650000',
    dayOfMonth: 9,
    category: 'Kids Expenses',
    account: 'BCA - 2332',
    status: 'paused',
    pausedSince: { months: -2, day: 20 },
    start: { months: -6, day: 1 },
    totalOccurrences: 12,
  },
  {
    name: 'Dad Salary',
    type: 'income',
    amount: '24000000',
    dayOfMonth: 25,
    category: 'Dad Salary',
    account: 'BCA - 2332',
    end: { months: 12, day: 31 },
    start: { months: -24, day: 1 },
  },
  {
    name: 'Fixed Deposit Interest',
    type: 'income',
    amount: '177000',
    dayOfMonth: 11,
    category: 'Fixed Deposits',
    account: 'BCA - 2332',
    start: { months: -11, day: 11 },
    end: { months: 12, day: 31 },
  },
  {
    name: 'Bond Coupon',
    type: 'income',
    amount: '1200000',
    dayOfMonth: 7,
    category: 'Bonds',
    account: 'BCA - 2332',
    frequency: 'monthly',
    intervalCount: 1,
    start: { months: -11, day: 7 },
    end: { months: 24, day: 31 },
  },
  {
    name: 'Quarterly Insurance',
    type: 'expense',
    amount: '1600000',
    dayOfMonth: 16,
    category: 'Insurance',
    account: 'BCA - 2332',
    frequency: 'monthly',
    intervalCount: 3,
    start: { months: -11, day: 1 },
    end: { months: 12, day: 31 },
  },
  {
    name: 'Gym Membership',
    type: 'expense',
    amount: '450000',
    dayOfMonth: 2,
    category: 'Entertainment',
    account: 'BCA Credit Card',
    status: 'cancelled',
    start: { months: -8, day: 1 },
  },
];
