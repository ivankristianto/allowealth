import { describe, expect, it } from 'bun:test';
import { PASSKEY_NAME_MAX_LENGTH, passkeyDisplayName, passkeyNameError } from './passkey-name';

describe('passkeyDisplayName', () => {
  it('shows a name of its own, and "Passkey" without one', () => {
    expect(passkeyDisplayName('Work phone')).toBe('Work phone');
    expect(passkeyDisplayName(null)).toBe('Passkey');
    expect(passkeyDisplayName('  ')).toBe('Passkey');
  });
});

describe('passkeyNameError', () => {
  it('refuses blank names and names over the limit, ignoring outer spaces', () => {
    const longest = 'a'.repeat(PASSKEY_NAME_MAX_LENGTH);
    expect(passkeyNameError(` ${longest} `)).toBeNull();
    expect(passkeyNameError(`${longest}a`)).toBe('Use 64 characters or fewer');
    expect(passkeyNameError('   ')).toBe('Enter a name');
  });
});
