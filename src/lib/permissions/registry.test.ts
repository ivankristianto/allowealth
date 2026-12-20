import { describe, expect, test } from 'bun:test';
import {
  PERMISSIONS,
  PERMISSION_IDS,
  expandPermissionGrants,
  isOptInPermission,
  isPermission,
  isReadPermission,
} from './registry';

const STANDARD_PERMISSIONS = PERMISSION_IDS.filter((id) => !isOptInPermission(id));
const STANDARD_READ_PERMISSIONS = STANDARD_PERMISSIONS.filter(isReadPermission);

describe('permission registry', () => {
  test('every permission is resource:action with a label and description', () => {
    for (const permission of PERMISSIONS) {
      expect(permission.id).toMatch(/^[a-z]+:[a-z]+$/);
      expect(permission.label.length).toBeGreaterThan(0);
      expect(permission.description.length).toBeGreaterThan(0);
    }
    expect(new Set(PERMISSION_IDS).size).toBe(PERMISSION_IDS.length);
  });

  test('covers the resources the allowlist and tools use', () => {
    const resources = new Set(PERMISSION_IDS.map((id) => id.split(':')[0]));
    expect([...resources].sort()).toEqual([
      'accounts',
      'analytics',
      'budgets',
      'categories',
      'forecast',
      'funds',
      'fx',
      'members',
      'recurring',
      'reports',
      'settings',
      'transactions',
    ]);
  });

  test('isPermission accepts registry ids only', () => {
    expect(isPermission('transactions:read')).toBe(true);
    expect(isPermission('transactions:launch')).toBe(false);
    expect(isPermission('*')).toBe(false);
  });
});

describe('expandPermissionGrants', () => {
  test('"*" grants every non-opt-in permission', () => {
    expect(expandPermissionGrants(['*'])).toEqual(STANDARD_PERMISSIONS);
    expect(expandPermissionGrants(['*'])).not.toContain('accounts:write');
    expect(expandPermissionGrants(['*'])).not.toContain('transactions:attribute');
    expect(expandPermissionGrants(['*'])).not.toContain('members:read');
  });

  test('"*:read" grants every non-opt-in read permission and nothing else', () => {
    expect(expandPermissionGrants(['*:read'])).toEqual(STANDARD_READ_PERMISSIONS);
    expect(STANDARD_READ_PERMISSIONS.length).toBeGreaterThan(0);
    expect(expandPermissionGrants(['*:read'])).not.toContain('members:read');
  });

  test('opt-in permissions are granted when explicitly listed', () => {
    expect(
      expandPermissionGrants(['accounts:write', 'transactions:attribute', 'members:read'])
    ).toEqual(['transactions:attribute', 'accounts:write', 'members:read']);
  });

  test('explicit permissions come back in registry order without duplicates', () => {
    expect(
      expandPermissionGrants(['transactions:create', 'accounts:read', 'accounts:read'])
    ).toEqual(['transactions:create', 'accounts:read']);
  });

  test('a wildcard combined with explicit permissions grants their union', () => {
    const expanded = expandPermissionGrants(['*:read', 'transactions:create']);
    expect(expanded).toContain('transactions:create');
    expect(expanded.filter(isReadPermission)).toEqual(STANDARD_READ_PERMISSIONS);
  });

  test('ignores values the registry no longer knows instead of throwing', () => {
    expect(expandPermissionGrants(['transactions:launch', 'accounts:read'])).toEqual([
      'accounts:read',
    ]);
    expect(expandPermissionGrants([])).toEqual([]);
    expect(expandPermissionGrants('["*"]')).toEqual([]);
    expect(expandPermissionGrants(null)).toEqual([]);
    expect(expandPermissionGrants([42, { id: '*' }])).toEqual([]);
  });
});
