import { describe, expect, it } from 'bun:test';
import { getIconForCategory } from './categoryIcons';

describe('getIconForCategory', () => {
  it('matches a keyword anywhere in the name, ignoring case', () => {
    expect(getIconForCategory('Housing')).toBe('House');
    expect(getIconForCategory('HOUSING')).toBe('House');
    expect(getIconForCategory('My Housing Expenses')).toBe('House');
    expect(getIconForCategory('Home')).toBe('House');
    expect(getIconForCategory('  groceries  ')).toBe('ShoppingCart');
  });

  it('maps each known category to its icon', () => {
    expect(getIconForCategory('grocery shopping')).toBe('ShoppingCart');
    expect(getIconForCategory('Restaurant')).toBe('Utensils');
    expect(getIconForCategory('Food & Dining')).toBe('Utensils');
    expect(getIconForCategory('Transportation')).toBe('Car');
    expect(getIconForCategory('Movies & Entertainment')).toBe('Film');
    expect(getIconForCategory('Bills & Utilities')).toBe('Zap');
    expect(getIconForCategory('Work Expenses')).toBe('Briefcase');
    expect(getIconForCategory('Medical Expenses')).toBe('Heart');
  });

  it('takes the first keyword in table order when a name matches two', () => {
    expect(getIconForCategory('Food & Groceries')).toBe('ShoppingCart');
    expect(getIconForCategory('Medical Bills')).toBe('Zap');
  });

  it('falls back to the default icon, or the one given', () => {
    expect(getIconForCategory('')).toBe('CircleDollarSign');
    expect(getIconForCategory('Miscellaneous')).toBe('CircleDollarSign');
    expect(getIconForCategory('Unknown', 'Heart')).toBe('Heart');
    expect(getIconForCategory('Housing', 'Building')).toBe('Building');
  });
});
