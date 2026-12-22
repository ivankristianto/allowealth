import { describe, it, expect } from 'bun:test';
import { calculateBudgetStatus, calculateBudgetAlert, ALERT_THRESHOLDS } from './alerts';

describe('ALERT_THRESHOLDS', () => {
  it('should have correct threshold values', () => {
    expect(ALERT_THRESHOLDS.WARNING).toBe(80);
    expect(ALERT_THRESHOLDS.EXCEEDED).toBe(100);
  });
});

describe('calculateBudgetStatus', () => {
  it('should return healthy for under 80%', () => {
    expect(calculateBudgetStatus('100', '0')).toBe('healthy');
    expect(calculateBudgetStatus('100', '50')).toBe('healthy');
    expect(calculateBudgetStatus('100', '79.99')).toBe('healthy');
  });

  it('should return warning for 80% to 99%', () => {
    expect(calculateBudgetStatus('100', '80')).toBe('warning');
    expect(calculateBudgetStatus('100', '85')).toBe('warning');
    expect(calculateBudgetStatus('100', '99')).toBe('warning');
    expect(calculateBudgetStatus('100', '99.99')).toBe('warning');
  });

  it('should return warning at exactly 100% (on budget)', () => {
    expect(calculateBudgetStatus('100', '100')).toBe('warning');
  });

  it('should return exceeded above 100%', () => {
    expect(calculateBudgetStatus('100', '100.01')).toBe('exceeded');
    expect(calculateBudgetStatus('100', '120')).toBe('exceeded');
    expect(calculateBudgetStatus('100', '200')).toBe('exceeded');
  });

  it('does not round a spend just under the budget up to 100%', () => {
    expect(calculateBudgetStatus('1000000', '999999.99')).toBe('warning');
    expect(calculateBudgetStatus('1000000', '1000000')).toBe('warning');
    expect(calculateBudgetStatus('1000000', '1000000.01')).toBe('exceeded');
    expect(calculateBudgetStatus('1000000', '799999.99')).toBe('healthy');
  });

  it('gives the same status as calculateBudgetAlert at the 100% boundary', () => {
    expect(calculateBudgetAlert('Food', '1000000', '999999.99')?.status).toBe('warning');
    expect(calculateBudgetAlert('Food', '1000000', '1000000')?.status).toBe('warning');
    expect(calculateBudgetAlert('Food', '1000000', '1000000.01')?.status).toBe('exceeded');
  });

  it('should return healthy for zero or negative budget', () => {
    expect(calculateBudgetStatus('0', '50')).toBe('healthy');
    expect(calculateBudgetStatus('-100', '50')).toBe('healthy');
  });

  it('should handle zero spent', () => {
    expect(calculateBudgetStatus('100', '0')).toBe('healthy');
  });

  it('should handle very small budgets', () => {
    expect(calculateBudgetStatus('1', '0.5')).toBe('healthy');
    expect(calculateBudgetStatus('1', '0.8')).toBe('warning');
    expect(calculateBudgetStatus('1', '1')).toBe('warning');
    expect(calculateBudgetStatus('1', '1.01')).toBe('exceeded');
  });

  it('should handle decimal amounts', () => {
    // 80 / 100.5 = 79.6% -> healthy (just under 80%)
    expect(calculateBudgetStatus('100.5', '80')).toBe('healthy');
    // 80.4 / 100.5 = 80.0% -> warning (at or above 80%)
    expect(calculateBudgetStatus('100.5', '80.4')).toBe('warning');
    expect(calculateBudgetStatus('100.5', '100.5')).toBe('warning');
    expect(calculateBudgetStatus('100.5', '100.51')).toBe('exceeded');
  });

  it('should handle budget with zero spent', () => {
    expect(calculateBudgetStatus('100', '0')).toBe('healthy');
  });
});

describe('calculateBudgetAlert', () => {
  it('should return null for healthy budgets', () => {
    expect(calculateBudgetAlert('Food', '100', '50')).toBeNull();
    expect(calculateBudgetAlert('Food', '100', '79')).toBeNull();
  });

  it('should return warning alert at 80%', () => {
    const alert = calculateBudgetAlert('Food', '100', '80');
    expect(alert).not.toBeNull();
    if (alert) {
      expect(alert.category).toBe('Food');
      expect(alert.budget).toBe('100');
      expect(alert.spent).toBe('80');
      expect(alert.percentage).toBe(80);
      expect(alert.status).toBe('warning');
      expect(alert.remaining).toBe('20');
      expect(alert.overage).toBe('0');
    }
  });

  it('should return warning alert between 80% and 99%', () => {
    const alert = calculateBudgetAlert('Transport', '100', '85');
    if (alert) {
      expect(alert.status).toBe('warning');
      expect(alert.percentage).toBe(85);
    }
  });

  it('should return a warning alert at exactly 100%', () => {
    const alert = calculateBudgetAlert('Entertainment', '100', '100');
    expect(alert).not.toBeNull();
    if (alert) {
      expect(alert.status).toBe('warning');
      expect(alert.percentage).toBe(100);
      expect(alert.remaining).toBe('0');
      expect(alert.overage).toBe('0');
    }
  });

  it('should return exceeded alert over 100%', () => {
    const alert = calculateBudgetAlert('Shopping', '100', '120');
    if (alert) {
      expect(alert.status).toBe('exceeded');
      expect(alert.percentage).toBe(120);
      expect(alert.remaining).toBe('-20');
      expect(alert.overage).toBe('20');
    }
  });

  it('should return null for zero or negative budget', () => {
    expect(calculateBudgetAlert('Food', '0', '50')).toBeNull();
    expect(calculateBudgetAlert('Food', '-100', '50')).toBeNull();
  });

  it('should round percentage to 1 decimal', () => {
    const alert = calculateBudgetAlert('Food', '100', '83.333');
    expect(alert?.percentage).toBe(83.3);
  });

  it('should handle zero spent', () => {
    expect(calculateBudgetAlert('Food', '100', '0')).toBeNull();
  });
});
