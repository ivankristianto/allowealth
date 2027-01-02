import { describe, expect, it } from 'bun:test';
import { twoFactor } from 'better-auth/plugins';
import {
  challengeTwoFactorOnEverySignIn,
  OAUTH_CALLBACK_PATH,
  PASSKEY_SIGN_IN_PATH,
  passkeyAuthenticationOptions,
} from './two-factor-sign-in';

describe('challengeTwoFactorOnEverySignIn', () => {
  const [challenge] = challengeTwoFactorOnEverySignIn(twoFactor()).hooks.after;
  const matches = (path: string, context: object = {}) =>
    challenge.matcher({ path, context } as unknown as Parameters<typeof challenge.matcher>[0]);

  function passkeySignIn(userVerified: boolean): object {
    const context = {};
    passkeyAuthenticationOptions.afterVerification({
      ctx: { context },
      verification: { authenticationInfo: { userVerified } },
    });
    return context;
  }

  it('keeps the plugin challenge on the paths it already covers', () => {
    expect(matches('/sign-in/email')).toBe(true);
    expect(matches('/sign-in/username')).toBe(true);
  });

  it('adds the Google callback, ID token sign-in and unverified passkeys', () => {
    expect(matches(OAUTH_CALLBACK_PATH)).toBe(true);
    expect(matches('/sign-in/social')).toBe(true);
    expect(matches(PASSKEY_SIGN_IN_PATH, passkeySignIn(false))).toBe(true);
  });

  it('lets a passkey verified on the device through without a second step', () => {
    expect(matches(PASSKEY_SIGN_IN_PATH, passkeySignIn(true))).toBe(false);
  });

  it('challenges a passkey request whose verification never ran', () => {
    expect(matches(PASSKEY_SIGN_IN_PATH)).toBe(true);
  });

  it('leaves unrelated paths alone', () => {
    expect(matches('/get-session')).toBe(false);
    expect(matches('/sign-up/email')).toBe(false);
  });

  it('runs the plugin challenge handler unchanged', () => {
    const [original] = twoFactor().hooks.after;
    expect(challenge.handler.toString()).toBe(original.handler.toString());
  });
});
