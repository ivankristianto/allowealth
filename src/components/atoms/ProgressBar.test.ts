import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { compileAstro } from '../../../tests/helpers/compile-astro';

const ENTRY = 'src/components/atoms/ProgressBar';

describe('ProgressBar', () => {
  const buildDir = mkdtempSync(join(process.cwd(), 'node_modules', '.progress-bar-'));
  let render: (props: Record<string, unknown>) => Promise<string>;

  beforeAll(async () => {
    await compileAstro(buildDir, [`${ENTRY}.astro`]);
    const { default: ProgressBar } = await import(join(buildDir, `${ENTRY}.js`));
    const container = await AstroContainer.create();
    render = (props) => container.renderToString(ProgressBar, { props });
  });

  afterAll(() => rmSync(buildDir, { recursive: true, force: true }));

  it('is filled in the HTML itself, so content fetched later shows it without a script', async () => {
    expect(await render({ value: 68 })).toContain('width: 68%');
  });

  it('fills the whole bar and splits it at the limit when over', async () => {
    const html = await render({ value: 100, limitAt: 40, status: 'danger' });
    expect(html).toContain('width: 100%');
    expect(html).toContain('width: 40%');
  });
});
