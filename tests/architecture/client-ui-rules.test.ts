/** UI rules checked across components, so a new component can't skip them. */
import { describe, expect, it } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');

function sources(pattern: string): Array<[file: string, source: string]> {
  return Array.from(new Glob(pattern).scanSync({ cwd: ROOT }))
    .filter((file) => !file.includes('.test.'))
    .sort()
    .map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]);
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|<!--[\s\S]*?-->/gm, '');
}

describe('client UI rules', () => {
  // Feedback goes through toasts and <dialog> modals (CLAUDE.md, ADR quick reference)
  it('never opens a browser alert, confirm or prompt', () => {
    const offenders = sources('src/**/*.{astro,client.ts}')
      .filter(([, source]) =>
        /(?<![\w.])(?:window\.)?(alert|confirm|prompt)\(/.test(withoutComments(source))
      )
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  // A canvas chart is invisible to screen readers, so its numbers need a table too
  it('gives every chart canvas a screen-reader data table', () => {
    const components = sources('src/**/*.astro');
    const hasTable = (source: string) =>
      /<table class="sr-only"[^>]*aria-label=(?:"[^"]+"|\{[a-zA-Z_]\w*\})/.test(source);
    const hostsOf = (file: string) =>
      components.filter(([, source]) => source.includes(`/${basename(file)}'`));
    const everyHostHasTable = (file: string) => {
      const hosts = hostsOf(file);
      return hosts.length > 0 && hosts.every(([, source]) => hasTable(source));
    };
    const offenders = components
      .filter(([, source]) => source.includes('<canvas'))
      .filter(([file, source]) => !hasTable(source) && !everyHostHasTable(file))
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  // Pages load data through services; a fetch back to our own origin with the user's
  // cookie forwards credentials to whatever host the request claimed to be
  it('never fetches its own origin with the request cookie from a page', () => {
    const offenders = sources('src/{pages,components}/**/*.astro')
      .filter(
        ([, source]) =>
          source.includes('Astro.url.origin') ||
          source.includes("Astro.request.headers.get('cookie')")
      )
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });
});

const PHONE_PREFIX = /^(?:max-[\w-]+:)*/;
const TOUCH_PX = 44;

/** Smallest height and width a class list gives on phones, in px; Infinity for stretched widths. */
function phoneTouchSize(classes: string): { height: number; width: number } {
  let height = 0;
  let width = 0;
  for (const token of classes.split(/\s+/)) {
    const bare = token.replace(PHONE_PREFIX, '');
    // Prefixed for larger screens, hover or state: not what a phone gets
    if (bare.includes(':')) continue;
    const sized = bare.match(/^(size|h|min-h|w|min-w)-(\d+(?:\.5)?)$/);
    if (sized) {
      const px = Number(sized[2]) * 4;
      if (sized[1] !== 'w' && sized[1] !== 'min-w') height = Math.max(height, px);
      if (sized[1] !== 'h' && sized[1] !== 'min-h') width = Math.max(width, px);
    }
    if (bare === 'w-full' || bare === 'flex-1') width = Infinity;
  }
  return { height, width };
}

// Controls a thumb hits on phones (design-system.md: min 44x44px for mobile buttons)
const TOUCH_CONTROLS: Array<[file: string, control: string, classes: RegExp]> = [
  [
    'src/components/layouts/MobileCommandCenter.astro',
    'bottom tab',
    /const tabClass =\s*'([^']*)'/,
  ],
  [
    'src/components/layouts/MobileCommandCenter.astro',
    'Add transaction button',
    /class="([^"]*)"\s+data-open-transaction-drawer/,
  ],
  [
    'src/components/layouts/MobileCommandCenter.astro',
    'More sheet row',
    /const sheetRowClass =\s*'([^']*)'/,
  ],
  [
    'src/components/organisms/TransactionDrawer.astro',
    'Expense tab',
    /class="([^"]*)"\s+data-tab="expense"/,
  ],
  [
    'src/components/organisms/TransactionDrawer.astro',
    'Income tab',
    /class="([^"]*)"\s+data-tab="income"/,
  ],
  [
    'src/components/molecules/TransactionCard.astro',
    'row checkbox',
    /class="([^"]*)"\s+data-row-check/,
  ],
  [
    'src/components/partials/SecurityPasskeysListPartial.astro',
    'Remove passkey button',
    /className="([^"]*)"\s+aria-label="Remove passkey"/,
  ],
];

describe('touch targets', () => {
  it('reads phone sizes from size, height and width classes, ignoring larger-screen variants', () => {
    expect(phoneTouchSize('size-11 lg:size-8')).toEqual({ height: 44, width: 44 });
    expect(phoneTouchSize('h-full min-h-12 w-full')).toEqual({ height: 48, width: Infinity });
    expect(phoneTouchSize('max-lg:min-h-11 max-lg:min-w-11 h-8')).toEqual({
      height: 44,
      width: 44,
    });
    expect(phoneTouchSize('size-5 md:size-11')).toEqual({ height: 20, width: 20 });
  });

  for (const [file, control, locator] of TOUCH_CONTROLS) {
    it(`gives the ${control} in ${file} a 44px target on phones`, () => {
      const classes = readFileSync(join(ROOT, file), 'utf8').match(locator)?.[1];
      expect(classes).toBeDefined();
      const { height, width } = phoneTouchSize(classes ?? '');
      expect(height).toBeGreaterThanOrEqual(TOUCH_PX);
      // Flex children with no width class (tabs in a row) stretch to their track
      if (width > 0) expect(width).toBeGreaterThanOrEqual(TOUCH_PX);
    });
  }
});
