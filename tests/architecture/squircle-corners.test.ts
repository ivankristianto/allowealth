import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const globals = readFileSync('src/styles/globals.css', 'utf8');

const squircleBlock = (): string => {
  const start = globals.indexOf('@supports (corner-shape: squircle)');
  expect(start).toBeGreaterThan(-1);
  return globals.slice(start, globals.indexOf('\n}\n', start));
};

const DECLARATION = 'corner-shape: var(--corner-shape);';

const ruleSelectors = (block: string): string[] =>
  [...block.matchAll(/([^{}]+)\{\s*([^{}]*)\}/g)]
    .filter(([, , body]) => body.trim() === DECLARATION)
    .map(([, selector]) => selector.trim());

describe('squircle corners', () => {
  it('defines the corner-shape token', () => {
    expect(tokens).toMatch(/--corner-shape:\s*squircle;/);
  });

  it.each([
    "[class*='rounded-lg']",
    "[class*='rounded-xl']",
    "[class*='rounded-2xl']",
    "[class*='rounded-3xl']",
    "[class*='rounded-card']",
    "[class*='rounded-t-[var(--radius-card)]']",
    ".card:not([class*='rounded-'])",
    '.modal',
    '.alert',
    '.table',
    '.dashboard-rank-other > summary',
  ])('draws %s as a squircle where supported', (selector) => {
    const [main] = ruleSelectors(squircleBlock());
    expect(main).toContain(selector);
    expect(main).toEndWith(":not(.badge, [class*='rounded-full'])");
  });

  it('keeps the picker in its own @supports so an unknown ::picker cannot drop the main rule', () => {
    const block = squircleBlock();
    expect(block).toMatch(
      /@supports selector\(::picker\(select\)\) \{\s*\.select::picker\(select\) \{\s*corner-shape: var\(--corner-shape\);/
    );
    expect(ruleSelectors(block)[0]).not.toContain('::picker');
  });

  it('keeps pills, circles and radii under 8px round', () => {
    const block = squircleBlock();
    expect(block).not.toContain('.button-circle');
    expect(block).not.toMatch(/\[class\*='rounded-(sm|md|xs|full)'\],/);
  });

  it('sets no radius inside the block, so unsupported browsers draw the same size', () => {
    expect(squircleBlock()).not.toContain('border-radius');
  });
});
