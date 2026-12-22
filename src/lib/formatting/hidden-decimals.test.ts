import { describe, expect, it } from 'bun:test';
import { formatBudgetMoney } from '@/lib/budget/ledger';
import { formatMoneyString } from '@/lib/fire/format';
import { formatAccountBalance } from '@/lib/utils/account-row';
import { formatNetAmount, formatRowAmount } from '@/lib/utils/transaction-row';
import { formatCurrency as formatClientCurrency } from './currency-client';
import { formatCurrency, formatExactCurrency } from './currency';
import { withHiddenDecimals } from './hidden-decimals-context';

describe('hidden decimals', () => {
  it('shows whole units for the hidden currency only, rounded half up', () => {
    withHiddenDecimals(['IDR'], () => {
      expect(formatCurrency('1500000.25', 'IDR')).toBe('Rp1.500.000');
      expect(formatCurrency('1500000.75', 'IDR')).toBe('Rp1.500.001');
      expect(formatCurrency('-2000000.50', 'IDR')).toBe('-Rp2.000.001');
      expect(formatCurrency('-0.40', 'IDR')).toBe('Rp0');
      expect(formatCurrency(0.12 + 0.95 + 0.43, 'IDR')).toBe('Rp2');
      expect(formatCurrency(10.5, 'IDR', { compact: true })).toBe('Rp11');
      expect(formatClientCurrency(1001.5, 'IDR')).toBe('Rp1.002');
      expect(formatClientCurrency(0.12 + 0.95 + 0.43, 'IDR')).toBe('Rp2');
      expect(formatExactCurrency('999999999999999.50', 'IDR')).toBe('Rp1.000.000.000.000.000');
      expect(formatBudgetMoney('1500.49', 'IDR')).toBe('Rp1.500');
      expect(formatMoneyString('-1000000.50', 'IDR')).toBe('-Rp1.000.001');
      expect(formatRowAmount(2500000.5, 'IDR', true)).toBe('+2.500.001');
      expect(formatNetAmount(0.3, 'IDR')).toBe('0');
      expect(formatAccountBalance(1000.5, 'IDR', false)).toBe('Rp1.001');
      expect(formatAccountBalance(0.4, 'IDR', true)).toBe('Rp0');

      expect(formatRowAmount(-0.4, 'IDR', false)).toBe('0');

      for (const amount of ['1.495', 1.495]) {
        expect(formatCurrency(amount, 'IDR')).toBe('Rp2');
      }
      expect(formatClientCurrency(1.495, 'IDR')).toBe('Rp2');
      expect(formatExactCurrency('1.495', 'IDR')).toBe('Rp2');
      expect(formatMoneyString('1.495', 'IDR')).toBe('Rp2');
      expect(formatBudgetMoney('1.495', 'IDR')).toBe('Rp2');
      expect(formatMoneyString('1.494', 'IDR')).toBe('Rp1');

      expect(formatCurrency('1234.56', 'USD')).toBe('$1,234.56');
      expect(formatExactCurrency('1234.56', 'USD')).toBe('$1,234.56');
      expect(formatMoneyString('1234.56', 'USD')).toBe('$1,234.56');
    });
  });

  it('keeps every decimal when no currency is hidden', () => {
    expect(formatCurrency('1500000.25', 'IDR')).toBe('Rp1.500.000,25');
    expect(formatExactCurrency('1500000.25', 'IDR')).toBe('Rp1.500.000,25');
    expect(formatMoneyString('1500000.25', 'IDR')).toBe('Rp1.500.000,25');
  });
});
