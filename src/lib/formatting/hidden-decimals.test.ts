import { describe, expect, it } from 'bun:test';
import { formatBudgetMoney } from '@/lib/budget/ledger';
import { formatMoneyString } from '@/lib/fire/format';
import { formatAccountBalance } from '@/lib/utils/account-row';
import { formatRowAmount } from '@/lib/utils/transaction-row';
import { formatCurrency as formatClientCurrency } from './currency-client';
import { formatCurrency, formatExactCurrency } from './currency';
import { withHiddenDecimals } from './hidden-decimals-context';

describe('hidden decimals', () => {
  it('shows whole units for the hidden currency only, rounded half up', () => {
    withHiddenDecimals(['IDR'], () => {
      expect(formatCurrency('2253096.28', 'IDR')).toBe('Rp2.253.096');
      expect(formatCurrency('135018903.72', 'IDR')).toBe('Rp135.018.904');
      expect(formatCurrency('-29812888.72', 'IDR')).toBe('-Rp29.812.889');
      expect(formatCurrency('10.50', 'IDR')).toBe('Rp11');
      expect(formatCurrency('-0.40', 'IDR')).toBe('Rp0');
      expect(formatClientCurrency(1001.5, 'IDR')).toBe('Rp1.002');
      expect(formatExactCurrency('999999999999999.50', 'IDR')).toBe('Rp1.000.000.000.000.000');
      expect(formatBudgetMoney('1500.49', 'IDR')).toBe('Rp1.500');
      expect(formatMoneyString('-1234567.50', 'IDR')).toBe('-Rp1.234.568');
      expect(formatRowAmount(48529101.6, 'IDR', true)).toBe('+48.529.102');
      expect(formatAccountBalance(1234.5, 'IDR', false)).toBe('Rp1.235');

      expect(formatCurrency('1234.56', 'USD')).toBe('$1,234.56');
      expect(formatExactCurrency('1234.56', 'USD')).toBe('$1,234.56');
      expect(formatMoneyString('1234.56', 'USD')).toBe('$1,234.56');
    });
  });

  it('keeps every decimal when no currency is hidden', () => {
    expect(formatCurrency('2253096.28', 'IDR')).toBe('Rp2.253.096,28');
    expect(formatExactCurrency('2253096.28', 'IDR')).toBe('Rp2.253.096,28');
    expect(formatMoneyString('2253096.28', 'IDR')).toBe('Rp2.253.096,28');
  });
});
