import { describe, expect, it } from 'bun:test';
import { findLegacyTokens } from './legacy-scan';

const texts = (source: string) => findLegacyTokens(source).map((hit) => hit.text);

describe('findLegacyTokens', () => {
  it('reports names the codemod renames once each', () => {
    expect(texts('class="btn btn-accent bg-base-200 text-base-content/60"').sort()).toEqual([
      'bg-base-200',
      'btn',
      'btn-accent',
      'text-base-content',
    ]);
  });

  it('reports DaisyUI names the codemod cannot map', () => {
    expect(texts('class={`btn-${variant}`}')).toEqual(['btn-${variant}']);
    expect(texts('--radius-selector: 1rem; --depth: 1;')).toEqual(['--radius-selector', '--depth']);
    expect(texts('@plugin "daisyui";')).toEqual(['daisyui']);
    expect(texts('text-${tone}-content base-300')).toEqual(['base-300', '}-content']);
    expect(texts('textarea-error link-secondary')).toEqual(['textarea-error', 'link-secondary']);
  });

  it('passes Allowealth names and look-alikes', () => {
    const clean = [
      'class="button button-accent bg-surface-raised text-ink/60 border-edge"',
      'const btn = el; btn.focus();',
      'prose prose-neutral justify-content ::details-content',
      'data-testid="login-error" secondaryCurrency',
    ];
    for (const source of clean) expect(findLegacyTokens(source)).toEqual([]);
  });

  it('gives the line of each hit', () => {
    expect(findLegacyTokens('ok\n\nbg-base-100').map((hit) => hit.line)).toEqual([3]);
  });
});
