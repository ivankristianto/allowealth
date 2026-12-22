import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const globals = readFileSync('src/styles/globals.css', 'utf8');

const squircleBlock = (): string => {
  const start = globals.indexOf('@supports (corner-shape: squircle)');
  expect(start).toBeGreaterThan(-1);
  const end = globals.indexOf('\n}\n', start);
  return globals.slice(start, end);
};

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
    '.modal',
    '.alert',
    '.select::picker(select)',
  ])('draws %s as a squircle where supported', (selector) => {
    const block = squircleBlock();
    expect(block).toContain(selector);
    expect(block).toContain('corner-shape: var(--corner-shape);');
  });

  it('keeps pills and circles round', () => {
    const block = squircleBlock();
    expect(block).toContain(":not(.badge, [class*='rounded-full'])");
    expect(block).not.toContain('.button-circle');
    expect(block).not.toMatch(/\[class\*='rounded-(sm|md|xs)'\]/);
  });

  it('sets no radius inside the block, so unsupported browsers draw the same size', () => {
    expect(squircleBlock()).not.toContain('border-radius');
  });
});
