import { ARGON2ID_PREFIX, argon2idHasher } from './password-argon2id';
import { PBKDF2_PREFIX, verifyPbkdf2 } from './password-pbkdf2';

export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length < 12) {
    throw new Error('Password must be at least 12 characters long');
  }

  return argon2idHasher.hash(password);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) {
    return false;
  }

  if (hash.startsWith(ARGON2ID_PREFIX)) {
    return argon2idHasher.verify(password, hash);
  }

  if (hash.startsWith(PBKDF2_PREFIX)) {
    return verifyPbkdf2(password, hash);
  }

  return false;
}
