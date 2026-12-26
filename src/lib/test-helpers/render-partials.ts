import { basename } from 'node:path';
import { spyOn } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

export function renderPartialsAsProps() {
  return spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
    async (component: unknown, options?: { props?: unknown }) =>
      JSON.stringify({ partial: basename(String(component)), props: options?.props })
  );
}
