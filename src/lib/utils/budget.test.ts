/**
 * Budget Utils Tests
 * ==================
 * Tests for shared budget status helpers.
 */

import { describe, it, expect } from 'bun:test';
import {
  calculateAllocationDistribution,
  getBudgetStatus,
  getCategoryColor,
  isValidHexColor,
  sanitizeColor,
} from './budget';

describe('getBudgetStatus', () => {
  it('should return warning/review "On Budget" for exactly 100%', () => {
    const result = getBudgetStatus(100);
    expect(result.status).toBe('warning');
    expect(result.badgeVariant).toBe('review');
    expect(result.label).toBe('On Budget');
  });

  it('should return danger/exceeded for > 100%', () => {
    const result = getBudgetStatus(100.1);
    expect(result.status).toBe('danger');
    expect(result.badgeVariant).toBe('exceeded');
    expect(result.label).toBe('Over Budget');
  });

  it('should return warning/review for >= 80% and < 100%', () => {
    const result = getBudgetStatus(80);
    expect(result.status).toBe('warning');
    expect(result.badgeVariant).toBe('review');
    expect(result.label).toBe('Near Limit');
  });

  it('should return ok/optimal for < 80%', () => {
    const result = getBudgetStatus(79.9);
    expect(result.status).toBe('ok');
    expect(result.badgeVariant).toBe('optimal');
    expect(result.label).toBe('On Track');
  });
});

describe('getBudgetStatus critical flag', () => {
  it('should return exceeded badge for 100-149%', () => {
    const result = getBudgetStatus(125);
    expect(result.status).toBe('danger');
    expect(result.badgeVariant).toBe('exceeded');
    expect(result.isCritical).toBe(false);
  });

  it('should return critical badge for 150%+', () => {
    const result = getBudgetStatus(150);
    expect(result.status).toBe('danger');
    expect(result.badgeVariant).toBe('exceeded');
    expect(result.isCritical).toBe(true);
  });

  it('should return critical badge for 225%', () => {
    const result = getBudgetStatus(225);
    expect(result.isCritical).toBe(true);
  });

  it('should not be critical below 150%', () => {
    expect(getBudgetStatus(0).isCritical).toBe(false);
    expect(getBudgetStatus(79).isCritical).toBe(false);
    expect(getBudgetStatus(80).isCritical).toBe(false);
    expect(getBudgetStatus(100).isCritical).toBe(false);
    expect(getBudgetStatus(149).isCritical).toBe(false);
  });
});

describe('getCategoryColor', () => {
  it('should return a valid hex color string', () => {
    const color = getCategoryColor('Housing');
    expect(color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('should return consistent color for same category name', () => {
    const color1 = getCategoryColor('Housing');
    const color2 = getCategoryColor('Housing');
    expect(color1).toBe(color2);
  });

  it('should return different colors for different categories', () => {
    const housingColor = getCategoryColor('Housing', 0);
    const groceriesColor = getCategoryColor('Groceries', 1);
    expect(housingColor).not.toBe(groceriesColor);
  });

  it('should use index when provided', () => {
    const color1 = getCategoryColor('Test', 0);
    const color2 = getCategoryColor('Test', 1);
    expect(color1).not.toBe(color2);
  });

  it('should cycle through colors when index exceeds array length', () => {
    const color0 = getCategoryColor('Test', 0);
    const color10 = getCategoryColor('Test', 10);
    expect(color0).toBe(color10);
  });
});

describe('calculateAllocationDistribution', () => {
  it('should calculate distribution weights correctly', () => {
    const categories = [
      { name: 'Housing', budget_amount: '40000000' },
      { name: 'Groceries', budget_amount: '8000000' },
      { name: 'Transport', budget_amount: '2000000' },
    ];

    const distribution = calculateAllocationDistribution(categories);

    expect(distribution).toHaveLength(3);
    // Total is 50,000,000
    expect(distribution[0].name).toBe('Housing'); // Largest first
    expect(distribution[0].weight).toBe(80); // 40M / 50M * 100
    expect(distribution[1].name).toBe('Groceries');
    expect(distribution[1].weight).toBe(16); // 8M / 50M * 100
    expect(distribution[2].name).toBe('Transport');
    expect(distribution[2].weight).toBe(4); // 2M / 50M * 100
  });

  it('should sort distribution by weight descending', () => {
    const categories = [
      { name: 'Small', budget_amount: '1000000' },
      { name: 'Large', budget_amount: '10000000' },
      { name: 'Medium', budget_amount: '5000000' },
    ];

    const distribution = calculateAllocationDistribution(categories);

    expect(distribution[0].name).toBe('Large');
    expect(distribution[1].name).toBe('Medium');
    expect(distribution[2].name).toBe('Small');
  });

  it('should filter out categories with zero budget', () => {
    const categories = [
      { name: 'Housing', budget_amount: '40000000' },
      { name: 'Empty', budget_amount: '0' },
      { name: 'Transport', budget_amount: '2000000' },
    ];

    const distribution = calculateAllocationDistribution(categories);

    expect(distribution).toHaveLength(2);
    expect(distribution.find((d) => d.name === 'Empty')).toBeUndefined();
  });

  it('should return empty array when total is zero', () => {
    const categories = [
      { name: 'Empty1', budget_amount: '0' },
      { name: 'Empty2', budget_amount: '0' },
    ];

    const distribution = calculateAllocationDistribution(categories);

    expect(distribution).toHaveLength(0);
  });

  it('should handle empty categories array', () => {
    const distribution = calculateAllocationDistribution([]);
    expect(distribution).toHaveLength(0);
  });

  it('should assign colors to each distribution item', () => {
    const categories = [
      { name: 'Housing', budget_amount: '40000000' },
      { name: 'Groceries', budget_amount: '8000000' },
    ];

    const distribution = calculateAllocationDistribution(categories);

    distribution.forEach((item) => {
      expect(item.color).toMatch(/^#[0-9a-f]{6}$/i);
    });
  });

  it('should include limit in distribution items', () => {
    const categories = [{ name: 'Housing', budget_amount: '40000000' }];

    const distribution = calculateAllocationDistribution(categories);

    expect(distribution[0].limit).toBe(40000000);
  });

  it('should handle string amounts with decimals', () => {
    const categories = [
      { name: 'Rent', budget_amount: '1500.50' },
      { name: 'Food', budget_amount: '500.25' },
    ];

    const distribution = calculateAllocationDistribution(categories);
    const totalWeight = distribution.reduce((sum, item) => sum + item.weight, 0);

    // Weights should sum to 100%
    expect(Math.round(totalWeight)).toBe(100);
  });
});

describe('isValidHexColor', () => {
  it('should validate correct 6-character hex colors', () => {
    expect(isValidHexColor('#ea580c')).toBe(true);
    expect(isValidHexColor('#FFFFFF')).toBe(true);
    expect(isValidHexColor('#000000')).toBe(true);
    expect(isValidHexColor('#AbCdEf')).toBe(true);
  });

  it('should reject invalid color formats', () => {
    expect(isValidHexColor('')).toBe(false);
    expect(isValidHexColor('ea580c')).toBe(false); // Missing #
    expect(isValidHexColor('#fff')).toBe(false); // 3-char shorthand
    expect(isValidHexColor('#gggggg')).toBe(false); // Invalid hex chars
    expect(isValidHexColor('#ea580c; xss')).toBe(false); // XSS attempt
    expect(isValidHexColor('javascript:alert(1)')).toBe(false); // XSS attempt
  });
});

describe('sanitizeColor', () => {
  it('should return valid colors unchanged', () => {
    expect(sanitizeColor('#ea580c')).toBe('#ea580c');
    expect(sanitizeColor('#FFFFFF')).toBe('#FFFFFF');
  });

  it('should return default gray for invalid colors', () => {
    expect(sanitizeColor('')).toBe('#6b7280');
    expect(sanitizeColor('invalid')).toBe('#6b7280');
    expect(sanitizeColor('#fff')).toBe('#6b7280'); // 3-char not allowed
  });

  it('should sanitize potential XSS payloads', () => {
    expect(sanitizeColor('#ea580c; alert(1)')).toBe('#6b7280');
    expect(sanitizeColor('javascript:alert(1)')).toBe('#6b7280');
    expect(sanitizeColor('<script>alert(1)</script>')).toBe('#6b7280');
  });
});

describe('calculateAllocationDistribution edge cases', () => {
  it('should handle negative budget amounts by filtering them out', () => {
    const categories = [
      { name: 'Valid', budget_amount: '2000' },
      { name: 'Negative', budget_amount: '-500' },
    ];
    const distribution = calculateAllocationDistribution(categories);

    // Negative budgets should be filtered (parseFloat returns negative, > 0 check fails)
    // Only the valid positive budget should be included
    expect(distribution).toHaveLength(1);
    expect(distribution[0].name).toBe('Valid');
    expect(distribution[0].weight).toBe(100); // 100% since it's the only valid item
  });

  it('should handle NaN string amounts gracefully', () => {
    const categories = [
      { name: 'Invalid', budget_amount: 'abc' },
      { name: 'Valid', budget_amount: '1000' },
    ];
    const distribution = calculateAllocationDistribution(categories);

    // NaN is treated as 0 and filtered out
    expect(distribution).toHaveLength(1);
    expect(distribution[0].name).toBe('Valid');
  });

  it('should handle missing budget_amount', () => {
    const categories = [
      { name: 'NoAmount', budget_amount: '' },
      { name: 'Valid', budget_amount: '1000' },
    ];
    const distribution = calculateAllocationDistribution(categories);

    expect(distribution).toHaveLength(1);
  });
});
