import { describe, expect, it } from 'bun:test';
import { isNavPathActive, navCurrentValue } from './nav-path';

describe('isNavPathActive', () => {
  it('treats the root as the dashboard', () => {
    expect(isNavPathActive('/dashboard', '/')).toBe(true);
    expect(isNavPathActive('/dashboard', '/dashboard')).toBe(true);
    expect(isNavPathActive('/dashboard', '/dashboard/overview')).toBe(true);
  });

  it('matches exact and nested routes', () => {
    expect(isNavPathActive('/transactions', '/transactions')).toBe(true);
    expect(isNavPathActive('/transactions', '/transactions/export')).toBe(true);
    expect(isNavPathActive('/budget', '/budget/history')).toBe(true);
    expect(isNavPathActive('/reports', '/reports/monthly')).toBe(true);
  });

  it('keeps settings active on every settings section', () => {
    expect(isNavPathActive('/settings', '/settings')).toBe(true);
    expect(isNavPathActive('/settings', '/settings/security')).toBe(true);
    expect(isNavPathActive('/settings', '/settings/profile')).toBe(true);
  });

  it('keeps exact navigation on its own page, including a trailing slash', () => {
    expect(isNavPathActive('/admin', '/admin/', { exact: true })).toBe(true);
    expect(isNavPathActive('/admin', '/admin/users', { exact: true })).toBe(false);
    expect(isNavPathActive('/settings', '/settings/profile', { exact: true })).toBe(false);
  });

  it('does not match unrelated routes or shared prefixes', () => {
    expect(isNavPathActive('/budget', '/budgets')).toBe(false);
    expect(isNavPathActive('/reports', '/report')).toBe(false);
    expect(isNavPathActive('/reports', '/reporting')).toBe(false);
    expect(isNavPathActive('/accounts', '/dashboard')).toBe(false);
    expect(isNavPathActive('/transactions', '/accounts')).toBe(false);
  });
});

describe('navCurrentValue', () => {
  it('distinguishes the Settings index from its sections', () => {
    expect(navCurrentValue('/settings', '/settings/')).toBe('page');
    expect(navCurrentValue('/settings', '/settings/security')).toBe('location');
    expect(navCurrentValue('/settings', '/dashboard')).toBeUndefined();
    expect(navCurrentValue('/transactions', '/transactions')).toBe('page');
    expect(navCurrentValue('/admin', '/admin/users', { exact: true })).toBeUndefined();
  });
});
