import { describe, it, expect } from 'bun:test';
import {
  getProgressBarStatusColors,
  type BudgetStatusClassName,
  type ProgressBarStatus,
} from './tokens';

describe('BudgetStatusClassName type', () => {
  it('should define exactly three status values', () => {
    const allStatuses: BudgetStatusClassName[] = ['status-ok', 'status-warning', 'status-danger'];
    expect(allStatuses).toHaveLength(3);
  });

  it('should be usable as function parameter type', () => {
    const testFn = (status: BudgetStatusClassName): string => status;
    expect(testFn('status-ok')).toBe('status-ok');
    expect(testFn('status-warning')).toBe('status-warning');
    expect(testFn('status-danger')).toBe('status-danger');
  });
});

describe('getProgressBarStatusColors', () => {
  it('should return correct colors for ok status', () => {
    expect(getProgressBarStatusColors('ok')).toBe('text-success bg-success/10');
  });

  it('should return correct colors for warning status', () => {
    expect(getProgressBarStatusColors('warning')).toBe('text-warning bg-warning/10');
  });

  it('should return correct colors for danger status', () => {
    expect(getProgressBarStatusColors('danger')).toBe('text-danger bg-danger/10');
  });

  it('should work with all ProgressBarStatus values', () => {
    const statuses: ProgressBarStatus[] = ['ok', 'warning', 'danger'];
    statuses.forEach((status) => {
      const result = getProgressBarStatusColors(status);
      expect(result).toContain('text-');
      expect(result).toContain('bg-');
    });
  });

  it('should return only color classes without typography', () => {
    const result = getProgressBarStatusColors('ok');
    expect(result).not.toContain('text-xs');
    expect(result).not.toContain('font-bold');
    expect(result).not.toContain('uppercase');
  });
});

describe('report chart tokens', () => {
  it('uses the shared expense breakdown palette in the report component', async () => {
    const source = await Bun.file(
      new URL('../components/organisms/ResourceAllocationChart.astro', import.meta.url)
    ).text();

    expect(source).toContain("import { EXPENSE_CHART_COLORS } from '@/lib/tokens'");
    expect(source).toContain('JSON.stringify(EXPENSE_CHART_COLORS)');
    expect(source).not.toMatch(/#[0-9a-f]{6}\b/i);
  });
});
