import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Glob } from 'bun';

const read = (path: string) => readFileSync(path, 'utf8');

describe('layout slots', () => {
  it('never renders a slot to a string just to test it', () => {
    // A discarded Astro.slots.render() also discards the slot's component scripts, and Astro
    // will not emit them again, so controls such as PeriodNavigator stop responding.
    const offenders = Array.from(
      new Glob('src/{layouts,components}/**/*.astro').scanSync('.')
    ).filter((file) => read(file).includes('Astro.slots.render('));
    expect(offenders).toEqual([]);
  });

  it('forwards the header slots only when the page passed them', () => {
    const protectedLayout = read('src/layouts/ProtectedLayout.astro');
    expect(protectedLayout).toContain(
      '{Astro.slots.has(\'header\') && <slot name="header" slot="header" />}'
    );
    expect(protectedLayout).toContain("{Astro.slots.has('header-actions') &&");
  });

  it('collapses the phone copy of the header slot when it is empty', () => {
    expect(read('src/layouts/MainLayout.astro')).toMatch(
      /empty:hidden lg:hidden"\s+data-header-slot-mobile/
    );
  });

  it('has no JS that measures the header to pad the page', () => {
    const mainLayout = read('src/layouts/MainLayout.astro');
    expect(mainLayout).not.toContain('syncMainPadding');
    expect(mainLayout).not.toContain('offsetHeight');
    expect(read('src/components/layouts/Header.astro')).toContain('sticky top-(--app-header-top)');
  });
});
