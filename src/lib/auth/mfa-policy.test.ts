import { expect, test } from 'bun:test';
import { parseMfaGeneration } from './mfa-policy';

test('requires an explicit activation identifier and rejects malformed configuration', () => {
  expect(parseMfaGeneration(undefined)).toBeUndefined();
  expect(parseMfaGeneration('')).toBeUndefined();
  expect(parseMfaGeneration('20261216-a')).toBe('20261216-a');
  expect(() => parseMfaGeneration('true')).toThrow('AUTH_MFA_REQUIRED_GENERATION');
  expect(() => parseMfaGeneration('20261216_A')).toThrow('AUTH_MFA_REQUIRED_GENERATION');
});
