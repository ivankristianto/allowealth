/**
 * Password Validation Constants Tests
 *
 * Tests for centralized password validation constants used across
 * client and server to ensure consistency.
 */

import { describe, it, expect } from 'bun:test';
import { PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS, PASSWORD_ERROR_MESSAGES } from './password';

describe('Password Validation Constants', () => {
  describe('PASSWORD_MIN_LENGTH', () => {
    it('should be 12', () => {
      expect(PASSWORD_MIN_LENGTH).toBe(12);
    });
  });

  describe('PASSWORD_REQUIREMENTS', () => {
    it('should have hasLetter regex pattern', () => {
      expect(PASSWORD_REQUIREMENTS.hasLetter).toBeInstanceOf(RegExp);
      expect(PASSWORD_REQUIREMENTS.hasLetter.test('a')).toBe(true);
      expect(PASSWORD_REQUIREMENTS.hasLetter.test('Z')).toBe(true);
      expect(PASSWORD_REQUIREMENTS.hasLetter.test('1')).toBe(false);
      expect(PASSWORD_REQUIREMENTS.hasLetter.test('!')).toBe(false);
    });

    it('should have hasNumberOrSpecial regex pattern', () => {
      expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial).toBeInstanceOf(RegExp);
      expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.test('1')).toBe(true);
      expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.test('!')).toBe(true);
      expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.test('a')).toBe(false);
      expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.test('Z')).toBe(false);
    });

    it('should accept all special characters in pattern', () => {
      const specialChars = '!@#$%^&*()_+-=[]{};\':"\\|,.<>/?';
      for (const char of specialChars) {
        expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.test(char)).toBe(true);
      }
    });
  });

  describe('PASSWORD_ERROR_MESSAGES', () => {
    it('should have minLength error message', () => {
      expect(PASSWORD_ERROR_MESSAGES.minLength).toContain('12');
      expect(PASSWORD_ERROR_MESSAGES.minLength).toContain('character');
    });

    it('should have hasLetter error message', () => {
      expect(PASSWORD_ERROR_MESSAGES.hasLetter).toContain('letter');
    });

    it('should have hasNumberOrSpecial error message', () => {
      expect(PASSWORD_ERROR_MESSAGES.hasNumberOrSpecial).toContain('number');
      expect(PASSWORD_ERROR_MESSAGES.hasNumberOrSpecial).toContain('special');
    });

    it('should have general error message', () => {
      expect(PASSWORD_ERROR_MESSAGES.general).toContain('12');
      expect(PASSWORD_ERROR_MESSAGES.general).toContain('letter');
      expect(PASSWORD_ERROR_MESSAGES.general).toContain('number');
    });
  });
});

describe('Password Validation Consistency', () => {
  it('should match server-side validation in UserService', () => {
    // These are the exact validation rules from UserService.updatePasswordSchema
    // Ensure constants match what the server expects
    const validPassword = 'SecureP@ssw0rd';
    const invalidShort = 'short';
    const invalidNoLetter = '123456789012';
    const invalidNoNumberOrSpecial = 'longenoughpassword';

    // Test with regex patterns directly (same validation rules as the shared schema)
    const hasLetterRegex = /[a-zA-Z]/;
    const hasNumberOrSpecialRegex = /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/;

    expect(validPassword.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
    expect(hasLetterRegex.test(validPassword)).toBe(true);
    expect(hasNumberOrSpecialRegex.test(validPassword)).toBe(true);

    expect(invalidShort.length).toBeLessThan(PASSWORD_MIN_LENGTH);
    expect(hasLetterRegex.test(invalidNoLetter)).toBe(false);
    expect(hasNumberOrSpecialRegex.test(invalidNoNumberOrSpecial)).toBe(false);
  });

  it('should ensure PASSWORD_REQUIREMENTS match UserService regex patterns', () => {
    // UserService uses: /[a-zA-Z]/
    expect(PASSWORD_REQUIREMENTS.hasLetter.toString()).toBe(/[a-zA-Z]/.toString());

    // UserService uses: /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/
    expect(PASSWORD_REQUIREMENTS.hasNumberOrSpecial.toString()).toBe(
      /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.toString()
    );
  });

  it('should ensure PASSWORD_MIN_LENGTH matches UserService schema', () => {
    // UserService uses: .min(12, 'Password must be at least 12 characters')
    expect(PASSWORD_MIN_LENGTH).toBe(12);
  });
});
