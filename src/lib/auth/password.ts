import { ARGON2ID_PREFIX, argon2idHasher } from './password-argon2id';
import { verifyPbkdf2 } from './password-pbkdf2';

export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length < 12) {
    throw new Error('Password must be at least 12 characters long');
  }

  return argon2idHasher.hash(password);
}

const HASH_THAT_NEVER_VERIFIES = '';

export async function hashPasswordOfAnyLength(password: string): Promise<string> {
  return password ? argon2idHasher.hash(password) : HASH_THAT_NEVER_VERIFIES;
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (hash?.startsWith(ARGON2ID_PREFIX)) {
    return argon2idHasher.verify(password, hash);
  }

  return verifyPbkdf2(password, hash);
}
