import { describe, expect, it } from 'bun:test';
import { twoFactor } from 'better-auth/plugins';
import {
  challengeTwoFactorOnEverySignIn,
  isUserVerifiedPasskeyAssertion,
  OAUTH_CALLBACK_PATH,
  PASSKEY_SIGN_IN_PATH,
} from './two-factor-sign-in';

function passkeyBody(flags: number) {
  const authenticatorData = new Uint8Array(37);
  authenticatorData[32] = flags;
  return {
    response: {
      response: { authenticatorData: Buffer.from(authenticatorData).toString('base64url') },
    },
  };
}

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;

describe('isUserVerifiedPasskeyAssertion', () => {
  it('reads the User Verified flag from the authenticator data', () => {
    expect(isUserVerifiedPasskeyAssertion(passkeyBody(USER_PRESENT | USER_VERIFIED))).toBe(true);
    expect(isUserVerifiedPasskeyAssertion(passkeyBody(USER_PRESENT))).toBe(false);
  });

  it('treats a missing or short authenticator data as unverified', () => {
    expect(isUserVerifiedPasskeyAssertion({})).toBe(false);
    expect(isUserVerifiedPasskeyAssertion(null)).toBe(false);
    expect(
      isUserVerifiedPasskeyAssertion({ response: { response: { authenticatorData: 'AAAA' } } })
    ).toBe(false);
  });
});

describe('challengeTwoFactorOnEverySignIn', () => {
  const [challenge] = challengeTwoFactorOnEverySignIn(twoFactor()).hooks.after;
  const matches = (path: string, body?: unknown) =>
    challenge.matcher({ path, body } as Parameters<typeof challenge.matcher>[0]);

  it('keeps the plugin challenge on the paths it already covers', () => {
    expect(matches('/sign-in/email')).toBe(true);
    expect(matches('/sign-in/username')).toBe(true);
  });

  it('adds the Google callback, ID token sign-in and unverified passkeys', () => {
    expect(matches(OAUTH_CALLBACK_PATH)).toBe(true);
    expect(matches('/sign-in/social')).toBe(true);
    expect(matches(PASSKEY_SIGN_IN_PATH, passkeyBody(USER_PRESENT))).toBe(true);
  });

  it('lets a passkey verified on the device through without a second step', () => {
    expect(matches(PASSKEY_SIGN_IN_PATH, passkeyBody(USER_PRESENT | USER_VERIFIED))).toBe(false);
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
