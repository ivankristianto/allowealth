import { Argon2idHasher } from '@/lib/auth/password-argon2id';
import { passwordHasher } from '@/lib/auth/password-hasher';

// Same algorithm and hash format, at a cost that keeps a sign-up under a millisecond.
// Production parameters (64 MiB, t=2) take about 50 ms per hash and dominated the unit run.
const CHEAP_ARGON2ID = { algorithm: 'argon2id', memoryCost: 1024, timeCost: 1 } as const;

/** Swaps the app-wide hasher's hash() for a low-cost Argon2id one; the test preload calls it. */
export function installCheapPasswordHasher(): void {
  if (!(passwordHasher instanceof Argon2idHasher)) return;
  passwordHasher.hash = (password: string) => Bun.password.hash(password, CHEAP_ARGON2ID);
}

/** Puts back the production hash() for tests that check real hashing; pair with installCheapPasswordHasher. */
export function restoreProductionPasswordHasher(): void {
  Reflect.deleteProperty(passwordHasher, 'hash');
}
