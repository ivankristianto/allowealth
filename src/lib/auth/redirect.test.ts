import { describe, expect, test } from 'bun:test';
import {
  GOOGLE_AUTH_ALLOWED_ORIGINS,
  postAuthDestination,
  sanitizeClientAuthNavigationTarget,
  sanitizePostAuthRedirect,
} from './redirect';

describe('sanitizePostAuthRedirect', () => {
  test('allows relative dashboard paths with query strings', () => {
    expect(sanitizePostAuthRedirect('/dashboard?tab=security')).toBe('/dashboard?tab=security');
  });

  test('rejects protocol-relative redirects', () => {
    expect(sanitizePostAuthRedirect('//evil.example')).toBe('');
  });

  test('rejects encoded leading slash redirects', () => {
    expect(sanitizePostAuthRedirect('/%2f%2fevil.example')).toBe('');
  });

  test('rejects absolute external URLs', () => {
    expect(sanitizePostAuthRedirect('https://evil.example/steal')).toBe('');
  });

  test('keeps same-origin paths with their query and fragment', () => {
    expect(sanitizePostAuthRedirect('/transactions')).toBe('/transactions');
    expect(sanitizePostAuthRedirect('/settings/security?tab=sessions#passkeys')).toBe(
      '/settings/security?tab=sessions#passkeys'
    );
    expect(sanitizePostAuthRedirect('/budget/../reports')).toBe('/reports');
  });

  const rejected: Array<[string, string | null]> = [
    ['empty', ''],
    ['missing', null],
    ['relative without a leading slash', 'dashboard'],
    ['absolute http', 'http://evil.example'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:text/html,hi'],
    ['protocol-relative', '//evil.example/path'],
    ['protocol-relative after whitespace', '  //evil.example'],
    ['leading backslash', '\\evil.example'],
    ['slash then backslash', '/\\evil.example'],
    ['tab inside the leading slashes', '/\t/evil.example'],
    ['encoded slash', '/%2F%2Fevil.example'],
    ['encoded backslash', '/%5cevil.example'],
    ['dot segment before the double slash', '/.//evil.example'],
    ['parent segment before the double slash', '/..//evil.example'],
    ['encoded dot segment', '/%2e//evil.example'],
    ['encoded parent segment', '/%2E%2E//evil.example'],
    ['dot segment before a backslash', '/./\\evil.example'],
    ['path that climbs back to a double slash', '/a/..//evil.example'],
    ['dot segment before an encoded slash', '/./%2fevil.example'],
  ];
  for (const [label, value] of rejected) {
    test(`rejects ${label}`, () => {
      expect(sanitizePostAuthRedirect(value)).toBe('');
    });
  }
});

describe('postAuthDestination', () => {
  test('returns a valid path unchanged', () => {
    expect(postAuthDestination('/transactions?month=2026-05')).toBe('/transactions?month=2026-05');
  });

  for (const value of [
    undefined,
    '',
    '//evil.example',
    'https://evil.example',
    '/.//evil.example',
  ]) {
    test(`falls back to the dashboard for ${JSON.stringify(value)}`, () => {
      expect(postAuthDestination(value)).toBe('/dashboard');
    });
  }
});

describe('sanitizeClientAuthNavigationTarget', () => {
  const currentOrigin = 'https://app.allowealth.com';

  test('allows same-origin absolute URLs', () => {
    expect(
      sanitizeClientAuthNavigationTarget('https://app.allowealth.com/dashboard?tab=security', {
        currentOrigin,
      })
    ).toBe('/dashboard?tab=security');
  });

  test('rejects cross-origin absolute URLs without an allowlist', () => {
    expect(
      sanitizeClientAuthNavigationTarget('https://evil.example/steal', {
        currentOrigin,
      })
    ).toBe('');
  });

  test('allows Google OAuth redirects only for configured origins', () => {
    expect(
      sanitizeClientAuthNavigationTarget(
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=test',
        {
          currentOrigin,
          allowedExternalOrigins: GOOGLE_AUTH_ALLOWED_ORIGINS,
        }
      )
    ).toBe('https://accounts.google.com/o/oauth2/v2/auth?client_id=test');
  });

  test('rejects javascript scheme destinations', () => {
    expect(
      sanitizeClientAuthNavigationTarget('javascript:alert(1)', {
        currentOrigin,
      })
    ).toBe('');
  });
});
