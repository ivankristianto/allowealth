/**
 * Nanoid Validation Utility
 * ==========================
 * Validates nanoid format used for IDs in the application (categories, transactions, etc.)
 *
 * Security:
 * - Prevents malformed ID injection
 * - Validates against expected format (21 characters, URL-safe charset)
 * - Protects against path traversal and SQL injection via IDs
 *
 * Nanoid Specification:
 * - Default length: 21 characters
 * - Character set: A-Za-z0-9_- (alphanumeric + underscore + hyphen)
 * - URL-safe, collision-resistant
 */

export function isValidNanoid(id: string): boolean {
  if (!id || typeof id !== 'string') {
    return false;
  }

  return /^[A-Za-z0-9_-]{21}$/.test(id);
}
