import type { SavedPages } from './pages';

export const OFFLINE_COPY_FORMAT = 3;
export const OFFLINE_COPY_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const OFFLINE_COPY_PASSWORD_MIN_LENGTH = 12;

/** @see https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2 */
export const PBKDF2_ITERATIONS = 600_000;

const SALT_BYTES = 16;
/** @see https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams#iv */
const IV_BYTES = 12;

export interface OfflineCopyEnvelope {
  format: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  savedAt: number;
  expiresAt: number;
  data: ArrayBuffer;
}

interface SealedContent {
  savedAt: number;
  expiresAt: number;
  pages: SavedPages;
}

export type EnvelopeState = 'ready' | 'expired' | 'other-version' | 'damaged';

function isBytes(value: unknown, length: number): boolean {
  return value instanceof Uint8Array && value.byteLength === length;
}

export function envelopeState(envelope: OfflineCopyEnvelope, now = Date.now()): EnvelopeState {
  if (!Number.isFinite(envelope.expiresAt) || !Number.isFinite(envelope.savedAt)) return 'damaged';
  if (now >= envelope.expiresAt) return 'expired';
  if (envelope.format !== OFFLINE_COPY_FORMAT) return 'other-version';
  const complete =
    isBytes(envelope.salt, SALT_BYTES) &&
    isBytes(envelope.iv, IV_BYTES) &&
    envelope.data instanceof ArrayBuffer &&
    envelope.data.byteLength > 0;
  return complete ? 'ready' : 'damaged';
}

function linesOf({ savedAt, expiresAt, pages: { pages, ...rest } }: SealedContent) {
  const lines: unknown[] = [{ savedAt, expiresAt, pages: rest }, ...Object.entries(pages)];
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      if (lines.length === 0) return controller.close();
      await new Promise((resolve) => setTimeout(resolve));
      controller.enqueue(encoder.encode(`${JSON.stringify(lines.shift())}\n`));
    },
  });
}

function contentOf(text: string): SealedContent {
  const [head = '', ...lines] = text.trimEnd().split('\n');
  const { savedAt, expiresAt, pages } = JSON.parse(head) as SealedContent;
  const saved = lines.map((line) => JSON.parse(line) as [string, string]);
  return { savedAt, expiresAt, pages: { ...pages, pages: Object.fromEntries(saved) } };
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export async function sealPages(
  pages: SavedPages,
  password: string,
  savedAt = Date.now()
): Promise<OfflineCopyEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const expiresAt = savedAt + OFFLINE_COPY_LIFETIME_MS;
  const content: SealedContent = { savedAt, expiresAt, pages };
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await deriveKey(password, salt, 'encrypt'),
    await new Response(linesOf(content).pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  );
  return { format: OFFLINE_COPY_FORMAT, salt, iv, savedAt, expiresAt, data };
}

export async function openPages(
  envelope: OfflineCopyEnvelope,
  password: string
): Promise<SavedPages | null> {
  const key = await deriveKey(password, envelope.salt, 'decrypt');
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: envelope.iv }, key, envelope.data);
  } catch {
    return null;
  }
  const unpacked = new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
  const content = contentOf(await new Response(unpacked).text());
  const datesMatch =
    content.savedAt === envelope.savedAt && content.expiresAt === envelope.expiresAt;
  return datesMatch ? content.pages : null;
}
