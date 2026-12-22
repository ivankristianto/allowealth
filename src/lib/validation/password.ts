/**
 * Password Validation Constants
 *
 * Centralized password validation requirements used across client and server.
 * Ensures consistency between UI validation and backend security rules.
 *
 * @module lib/validation/password
 */

/**
 * Minimum password length requirement
 *
 * Passwords must be at least this many characters long.
 */
export const PASSWORD_MIN_LENGTH = 12;

/**
 * Password requirement regex patterns
 *
 * These patterns define the character class requirements for passwords.
 * All patterns are compatible with both JavaScript RegExp usage and shared validation schemas.
 */
export const PASSWORD_REQUIREMENTS = {
  /**
   * At least one letter (uppercase OR lowercase)
   *
   * The server validates for any letter, not separate uppercase/lowercase.
   * This matches the business requirement for "at least one letter".
   */
  hasLetter: /[a-zA-Z]/,

  /**
   * At least one number OR special character
   *
   * Accepts digits (0-9) or special characters (!@#$%^&* etc.)
   * User only needs to satisfy ONE of these, not both.
   */
  hasNumberOrSpecial: /[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/,
} as const;

/**
 * Regex source strings for client-side validation
 *
 * These are the source strings of the regex patterns, used when RegExp objects
 * cannot be passed directly (e.g., in Astro's define:vars).
 * MUST be kept in sync with PASSWORD_REQUIREMENTS.
 */
export const PASSWORD_REGEX_SOURCES = {
  hasLetter: PASSWORD_REQUIREMENTS.hasLetter.source,
  hasNumberOrSpecial: PASSWORD_REQUIREMENTS.hasNumberOrSpecial.source,
} as const;

/**
 * Password requirement error messages
 *
 * User-friendly messages displayed when validation fails.
 * These should match the messages shown in the UI.
 */
export const PASSWORD_ERROR_MESSAGES = {
  minLength: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
  hasLetter: 'Password must contain at least one letter',
  hasNumberOrSpecial: 'Password must contain at least one number or special character',
  general: `Password must be at least ${PASSWORD_MIN_LENGTH} characters with letters and numbers/special characters`,
} as const;
