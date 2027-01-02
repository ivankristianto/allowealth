import { describe, expect, it } from 'bun:test';
import {
  envelopeState,
  OFFLINE_COPY_FORMAT,
  OFFLINE_COPY_LIFETIME_MS,
  type OfflineCopyEnvelope,
  openPages,
  PBKDF2_ITERATIONS,
  sealPages,
} from './envelope';
import type { SavedPages } from './pages';

const PASSWORD = 'synthetic copy password';
const SAVED_AT = Date.UTC(2026, 0, 15, 10);
const PAGES: SavedPages = {
  currency: 'USD',
  month: '2026-01',
  pages: { 'USD /dashboard?': '<p>Demo wallet 12.30</p>' },
  entries: {},
};

const seal = () => sealPages(PAGES, PASSWORD, SAVED_AT);

function flipFirstByte(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const changed = bytes.slice();
  changed[0]! ^= 1;
  return changed;
}

describe('offline copy envelope', () => {
  it('opens with its password and no other', async () => {
    const envelope = await seal();

    expect(await openPages(envelope, PASSWORD)).toEqual(PAGES);
    expect(await openPages(envelope, `${PASSWORD}!`)).toBeNull();
  });

  it('uses a new salt and IV on every save', async () => {
    const [first, second] = await Promise.all([seal(), seal()]);

    expect(first.salt).not.toEqual(second.salt);
    expect(first.iv).not.toEqual(second.iv);
  });

  it('meets the OWASP iteration count for PBKDF2-HMAC-SHA256', () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it('keeps only the format, salt, IV and dates outside the ciphertext', async () => {
    const envelope = await seal();

    expect(Object.keys(envelope).sort()).toEqual([
      'data',
      'expiresAt',
      'format',
      'iv',
      'salt',
      'savedAt',
    ]);
    expect(new TextDecoder().decode(envelope.data)).not.toContain('Demo wallet');
  });

  const tampered: Array<[string, (envelope: OfflineCopyEnvelope) => Partial<OfflineCopyEnvelope>]> =
    [
      ['ciphertext', ({ data }) => ({ data: flipFirstByte(new Uint8Array(data)).buffer })],
      ['shortened ciphertext', ({ data }) => ({ data: data.slice(0, 20) })],
      ['salt', ({ salt }) => ({ salt: flipFirstByte(salt) })],
      ['IV', ({ iv }) => ({ iv: flipFirstByte(iv) })],
      ['save time', ({ savedAt }) => ({ savedAt: savedAt + 1 })],
      ['expiry', ({ expiresAt }) => ({ expiresAt: expiresAt + OFFLINE_COPY_LIFETIME_MS })],
    ];
  for (const [name, change] of tampered) {
    it(`refuses a changed ${name}`, async () => {
      const envelope = await seal();

      expect(await openPages({ ...envelope, ...change(envelope) }, PASSWORD)).toBeNull();
    });
  }
});

describe('offline copy state', () => {
  it('expires seven days after the save', async () => {
    const envelope = await seal();
    const expiry = SAVED_AT + 7 * 24 * 60 * 60 * 1000;

    expect(envelopeState(envelope, expiry - 1)).toBe('ready');
    expect(envelopeState(envelope, expiry)).toBe('expired');
  });

  it('names a copy from another version and a half-saved one', async () => {
    const envelope = await seal();

    for (const format of [1, OFFLINE_COPY_FORMAT + 1]) {
      expect(envelopeState({ ...envelope, format }, SAVED_AT)).toBe('other-version');
    }
    expect(envelopeState({ ...envelope, data: new ArrayBuffer(0) }, SAVED_AT)).toBe('damaged');
    expect(envelopeState({ ...envelope, savedAt: Number.NaN }, SAVED_AT)).toBe('damaged');
    expect(
      envelopeState({ ...envelope, salt: undefined } as unknown as OfflineCopyEnvelope, SAVED_AT)
    ).toBe('damaged');
  });
});
