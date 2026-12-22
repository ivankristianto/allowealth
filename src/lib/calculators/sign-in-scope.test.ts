import { describe, expect, test } from 'bun:test';
import { signInScope } from './sign-in-scope';

describe('sign-in scope', () => {
  const ana = { userId: 'ana', workspaceId: 'home', sessionId: 'first' };

  test('differs for another person, workspace or sign-in, and hides the session', () => {
    const scopes = [
      ana,
      { ...ana, userId: 'ben' },
      { ...ana, workspaceId: 'shop' },
      { ...ana, sessionId: 'second' },
    ].map(signInScope);
    expect(new Set(scopes).size).toBe(4);
    expect(signInScope({ ...ana })).toBe(scopes[0]!);
    expect(scopes[0]).not.toContain('first');
  });
});
