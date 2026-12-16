const SALT_LENGTH = 16;
const HASH_LENGTH = 32;
const MIN_ACCEPTED_ITERATIONS = 100_000;
const MAX_ACCEPTED_ITERATIONS = 2_000_000;
const ITERATIONS_PATTERN = /^[1-9][0-9]*$/;

export const PBKDF2_PREFIX = '$pbkdf2-sha256$';

function base64ToBuffer(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

export async function verifyPbkdf2(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) {
    return false;
  }

  try {
    if (!hash.startsWith(PBKDF2_PREFIX)) {
      return false;
    }

    const parts = hash.slice(PBKDF2_PREFIX.length).split('$');
    if (parts.length !== 3) {
      return false;
    }

    const [iterationsStr, saltBase64, storedHashBase64] = parts;

    if (!ITERATIONS_PATTERN.test(iterationsStr)) {
      return false;
    }

    const iterations = parseInt(iterationsStr, 10);
    if (
      !Number.isFinite(iterations) ||
      iterations < MIN_ACCEPTED_ITERATIONS ||
      iterations > MAX_ACCEPTED_ITERATIONS
    ) {
      return false;
    }

    const salt = base64ToBuffer(saltBase64);
    const storedHash = base64ToBuffer(storedHashBase64);

    if (salt.length !== SALT_LENGTH || storedHash.length !== HASH_LENGTH) {
      return false;
    }

    const encoder = new TextEncoder();
    const passwordBuffer = encoder.encode(password);

    const keyMaterial = await crypto.subtle.importKey('raw', passwordBuffer, 'PBKDF2', false, [
      'deriveBits',
    ]);

    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      storedHash.length * 8
    );

    const derivedHash = new Uint8Array(derivedBits);

    if (derivedHash.length !== storedHash.length) {
      return false;
    }

    let result = 0;
    for (let i = 0; i < derivedHash.length; i++) {
      result |= derivedHash[i] ^ storedHash[i];
    }

    return result === 0;
  } catch {
    return false;
  }
}
