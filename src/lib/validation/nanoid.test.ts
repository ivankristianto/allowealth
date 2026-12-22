import { describe, test, expect } from 'bun:test';
import { isValidNanoid } from './nanoid';

describe('isValidNanoid', () => {
  test('should accept valid 21-character nanoid', () => {
    const validId = 'V1StGXR8_Z5jdHi6B-myT';
    expect(isValidNanoid(validId)).toBe(true);
  });

  test('should accept nanoid with all allowed characters', () => {
    const validId = 'ABC123xyz_-ABC123xyz_';
    expect(isValidNanoid(validId)).toBe(true);
  });

  test('should reject nanoid with invalid length (too short)', () => {
    const shortId = 'shortID';
    expect(isValidNanoid(shortId)).toBe(false);
  });

  test('should reject nanoid with invalid length (too long)', () => {
    const longId = 'V1StGXR8_Z5jdHi6B-myTXXXXX';
    expect(isValidNanoid(longId)).toBe(false);
  });

  test('should reject nanoid with invalid characters (special chars)', () => {
    const invalidId = 'V1StGXR8@Z5jdHi6B-myT';
    expect(isValidNanoid(invalidId)).toBe(false);
  });

  test('should reject nanoid with invalid characters (spaces)', () => {
    const invalidId = 'V1StGXR8 Z5jdHi6B-myT';
    expect(isValidNanoid(invalidId)).toBe(false);
  });

  test('should reject nanoid with invalid characters (dots)', () => {
    const invalidId = 'V1StGXR8.Z5jdHi6B-myT';
    expect(isValidNanoid(invalidId)).toBe(false);
  });

  test('should reject empty string', () => {
    expect(isValidNanoid('')).toBe(false);
  });

  test('should reject null/undefined (type safety)', () => {
    expect(isValidNanoid(null as any)).toBe(false);
    expect(isValidNanoid(undefined as any)).toBe(false);
  });
});
