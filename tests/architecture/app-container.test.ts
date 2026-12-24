import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Glob } from 'bun';

const read = (path: string) => readFileSync(path, 'utf8');

describe('app container', () => {
  it('caps content at 1280px unless the page asks for the full width', async () => {
    const { APP_GUTTER_CLASS, appContainerClass } =
      await import('@/components/layouts/app-container');
    expect(appContainerClass()).toBe('mx-auto w-full max-w-7xl');
    expect(appContainerClass(true)).toBe('w-full');
    expect(APP_GUTTER_CLASS).toBe(
      'px-[max(1rem,var(--app-safe-left),var(--app-safe-right))] lg:px-6'
    );
  });

  it('gives the header row and the main content the same gutter and container', () => {
    for (const file of ['src/components/layouts/Header.astro', 'src/layouts/MainLayout.astro']) {
      const source = read(file);
      expect(source).toMatch(/class:list=\{\[[^\]]*\bAPP_GUTTER_CLASS\b/);
      expect(source).toMatch(/appContainerClass\(fullWidth\)/);
    }
    expect(read('src/components/layouts/Header.astro')).not.toContain('lg:px-10');
  });

  it('leaves the width and side padding of every page and bar to the layout', () => {
    const files = new Glob('src/{pages,components}/**/*.astro').scanSync('.');
    const offenders = Array.from(files).filter((file) =>
      /max-w-7xl|max-w-6xl|sm:px-2|@3xl:px-6/.test(read(file))
    );
    expect(offenders).toEqual([]);
  });

  it('uses one 24px gutter between the dashboard cards', () => {
    const dashboard = read('src/pages/dashboard.astro');
    expect(dashboard).not.toMatch(/md:(gap|space-y)-8/);
    expect(dashboard).toContain('md:gap-6');
  });

  it('keeps upcoming bill rows to name, amount, due state and account', () => {
    const widget = read('src/components/organisms/RecurringBillsWidget.astro');
    expect(widget).not.toContain('occurrence.category.name');
    expect(widget.match(/grid-cols-\[minmax\(0,1fr\)_auto_auto\]/g)).toHaveLength(2);
  });
});
