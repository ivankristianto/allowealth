import { DEFAULT_WORKSPACE_TIMEZONE } from '@/lib/constants/workspace-meta-keys';
import { getCurrentDateISO } from '@/lib/utils/date';

export const DEFAULT_SEED_MONTHS = 12;
export const MAX_SEED = 0xffffffff;
export const DEFAULT_SEED = 518;

const ANCHOR_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ID_ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
const ID_LENGTH = 21;
const ANCHOR_HOUR = 12;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const workspaceToday = () => getCurrentDateISO(DEFAULT_WORKSPACE_TIMEZONE, new Date());

export function isValidAnchor(value: string): boolean {
  if (!ANCHOR_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const state = {
  anchorIso: workspaceToday(),
  seed: DEFAULT_SEED,
  values: mulberry32(DEFAULT_SEED),
  ids: mulberry32(DEFAULT_SEED ^ 0x5eed),
};

export function configureSeedRun(options: { anchor?: string; seed?: number } = {}): void {
  const anchorIso = options.anchor ?? workspaceToday();
  if (!isValidAnchor(anchorIso)) {
    throw new Error(`Invalid anchor date: ${anchorIso}. Use YYYY-MM-DD.`);
  }
  const seed = options.seed ?? DEFAULT_SEED;
  state.anchorIso = anchorIso;
  state.seed = seed;
  state.values = mulberry32(seed);
  state.ids = mulberry32(seed ^ 0x5eed);
}

export function seedRunSettings(): { anchor: string; seed: number } {
  return { anchor: state.anchorIso, seed: state.seed };
}

export function anchorIso(): string {
  return state.anchorIso;
}

export function seedNow(): Date {
  const [year, month, day] = state.anchorIso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day, ANCHOR_HOUR, 0, 0, 0));
}

export function seedRandom(): number {
  return state.values();
}

export function randomInt(minInclusive: number, maxExclusive: number): number {
  return minInclusive + Math.floor(seedRandom() * (maxExclusive - minInclusive));
}

export function pickOne<T>(items: readonly T[]): T {
  return items[Math.floor(seedRandom() * items.length)]!;
}

export function seedId(): string {
  let id = '';
  for (let index = 0; index < ID_LENGTH; index++) {
    id += ID_ALPHABET[Math.floor(state.ids() * ID_ALPHABET.length)];
  }
  return id;
}
