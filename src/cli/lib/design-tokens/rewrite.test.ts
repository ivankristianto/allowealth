import { describe, expect, it } from 'bun:test';
import { rewriteSource } from './rewrite';

const rewrite = (source: string) => rewriteSource(source).text;

describe('rewriteSource', () => {
  it('renames surface, line and ink colours by utility', () => {
    expect(rewrite('class="bg-base-100 bg-base-200 bg-base-300 text-base-content"')).toBe(
      'class="bg-surface bg-surface-raised bg-surface-strong text-ink"'
    );
    expect(rewrite('class="border border-base-300 divide-base-200 border-t-base-200"')).toBe(
      'class="border border-edge divide-edge-subtle border-t-edge-subtle"'
    );
    expect(rewrite('ring-offset-base-100 ring-base-300 from-base-200 to-base-100')).toBe(
      'ring-offset-surface ring-edge from-surface-raised to-surface'
    );
  });

  it('keeps variants, opacity modifiers and the important flag', () => {
    expect(rewrite("'hover:bg-base-200/50 md:text-base-content/60 !border-base-300'")).toBe(
      "'hover:bg-surface-raised/50 md:text-ink/60 !border-edge'"
    );
    expect(rewrite("[class*='text-base-content/30']")).toBe("[class*='text-ink/30']");
  });

  it('maps on-colour pairs, error to danger and secondary to primary', () => {
    expect(
      rewrite('bg-accent text-accent-content bg-error text-error-content bg-secondary text-neutral')
    ).toBe('bg-accent text-on-accent bg-danger text-on-danger bg-primary text-ink-muted');
    expect(rewrite('bg-neutral text-neutral-content border-l-error')).toBe(
      'bg-ink-muted text-on-ink-muted border-l-danger'
    );
  });

  it('renames component classes and their selectors', () => {
    expect(rewrite('<button class="btn btn-accent btn-sm md:btn-md rounded-lg">')).toBe(
      '<button class="button button-accent button-sm md:button-md rounded-lg">'
    );
    expect(rewrite('.btn:hover, .btn-ghost, :is(.btn, .card-body) {')).toBe(
      '.button:hover, .button-ghost, :is(.button, .card-section) {'
    );
    expect(rewrite("el.closest('.modal-box'); el.classList.add('btn-disabled');")).toBe(
      "el.closest('.modal-body'); el.classList.add('button-disabled');"
    );
    expect(rewrite('badge badge-error alert alert-soft input input-error table-zebra')).toBe(
      'badge badge-danger alert alert-subtle input input-invalid table-striped'
    );
    expect(rewrite("class:list={['btn', { 'btn-active': on }]}")).toBe(
      "class:list={['button', { 'button-active': on }]}"
    );
  });

  it('renames custom properties', () => {
    expect(rewrite('color: var(--color-base-content); --btn-bg: var(--color-base-200);')).toBe(
      'color: var(--color-ink); --button-bg: var(--color-surface-raised);'
    );
    expect(
      rewrite('var(--color-error-hover) var(--color-neutral) var(--color-accent-content)')
    ).toBe('var(--color-danger-hover) var(--color-ink-muted) var(--color-on-accent)');
  });

  it('leaves look-alikes alone', () => {
    const untouched = [
      'const btn = document.querySelector("x");',
      'buttons.forEach((btn) => btn.addEventListener("click", go));',
      'if (!btn) return; return btn;',
      'for (const btn of buttons) {}',
      'const el = btn as HTMLButtonElement;',
      'this.btn.focus(); el?.btn',
      'prose prose-neutral text-neutral-500 bg-neutral-100',
      'data-testid="login-error" icon-error-template text-error-template',
      'secondaryCurrency secondary-storage --color-neutral-500',
      'text-base font-semibold justify-content place-content',
      '::details-content',
      '<Badge variant="error" color="neutral" />',
    ];
    for (const source of untouched) expect(rewrite(source)).toBe(source);
  });

  it('is idempotent', () => {
    const once = rewrite('class="btn btn-error bg-base-200 border-base-300 text-base-content/70"');
    expect(rewrite(once)).toBe(once);
  });

  it('reports each change with its line', () => {
    const { changes } = rewriteSource('a\nclass="bg-base-100"\n');
    expect(changes).toEqual([{ line: 2, from: 'bg-base-100', to: 'bg-surface' }]);
  });
});
