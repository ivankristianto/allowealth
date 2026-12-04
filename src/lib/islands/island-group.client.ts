/**
 * Island groups: the regions of a page that reload together from one `_render=html` request.
 * See docs/architecture/002-interactive-pages.md, "Island groups".
 */

import { csrfFetch } from '@/lib/csrf-client';
import type { Currency } from '@/lib/constants/currency';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { parsePartials } from './partials';

export interface IslandRegionConfig {
  /** False leaves the region usable while it reloads (no inert, no aria-busy, no skeleton). */
  busy?: boolean;
  /** Replaces the default swap of the region's contents, e.g. to animate rows in. */
  render?: (region: HTMLElement, html: string) => void;
}

export interface IslandGroupConfig<Name extends string> {
  endpoint: string;
  /** Keyed by partial name; each matches an `<IslandRegion name>` on the page. */
  regions: Record<Name, IslandRegionConfig>;
  /** Sent as `currency` on every request, so no page can forget it. */
  currency: () => Currency;
  root?: ParentNode;
}

export interface RefreshOptions<Name extends string> {
  /** Defaults to every region in the group. */
  regions?: Name[];
  /** Defaults to `all`. */
  partial?: string;
}

export type RefreshResult =
  { status: 'rendered'; partials: Record<string, string> } | { status: 'superseded' };

export interface IslandGroup<Name extends string> {
  /** Fetches the regions' partials and swaps them in. Throws only if this is still the latest request. */
  refresh(params: URLSearchParams, options?: RefreshOptions<Name>): Promise<RefreshResult>;
  abort(): void;
  region(name: Name): HTMLElement | null;
}

export function createIslandGroup<Name extends string>(
  config: IslandGroupConfig<Name>
): IslandGroup<Name> {
  const allNames = Object.keys(config.regions) as Name[];
  // Ownership is per region: a newer request for a region takes it over, and a request
  // is aborted only once every region it asked for has a newer owner.
  const owners = new Map<Name, number>();
  const controllers = new Map<number, AbortController>();
  let requestCount = 0;

  const root = () => config.root ?? document;

  function region(name: Name): HTMLElement | null {
    return root().querySelector<HTMLElement>(`[data-island-region="${name}"]`);
  }

  function skeleton(name: Name): HTMLElement | null {
    return root().querySelector<HTMLElement>(`[data-island-skeleton="${name}"]`);
  }

  // Attributes on the wrapper only: a hidden class on responsive markup inside fights md:grid and friends.
  function setBusy(name: Name, busy: boolean): void {
    if (config.regions[name].busy === false) return;
    const element = region(name);
    if (element) {
      element.inert = busy;
      if (busy) element.setAttribute('aria-busy', 'true');
      else element.removeAttribute('aria-busy');
    }
    const cover = skeleton(name);
    if (cover) cover.hidden = !busy;
  }

  function abortOrphans(): void {
    const owning = new Set(owners.values());
    for (const [id, controller] of controllers) {
      if (!owning.has(id)) {
        controller.abort();
        controllers.delete(id);
      }
    }
  }

  async function refresh(
    params: URLSearchParams,
    options: RefreshOptions<Name> = {}
  ): Promise<RefreshResult> {
    const names = options.regions ?? allNames;
    const id = ++requestCount;
    const controller = new AbortController();
    controllers.set(id, controller);
    names.forEach((name) => {
      owners.set(name, id);
      setBusy(name, true);
    });
    abortOrphans();

    const owned = () => names.filter((name) => owners.get(name) === id);
    const query = new URLSearchParams(params);
    query.set('_render', 'html');
    query.set('_partial', options.partial ?? 'all');
    query.set('currency', config.currency());

    try {
      const response = await csrfFetch(`${config.endpoint}?${query.toString()}`, {
        headers: { Accept: 'text/html' },
        signal: controller.signal,
      });
      if (!response.ok) {
        const message = await response.text().catch(() => '');
        throw new Error(message || `HTTP error ${response.status}`);
      }
      const partials = parsePartials(await response.text());

      const current = owned();
      if (current.length === 0) return { status: 'superseded' };
      current.forEach((name) => {
        const element = region(name);
        const html = partials[name];
        if (!element || html === undefined) return;
        const render = config.regions[name].render;
        if (render) render(element, html);
        else replaceWithSanitizedHtml(element, html);
      });
      current.forEach((name) => setBusy(name, false));
      return { status: 'rendered', partials };
    } catch (error) {
      const current = owned();
      if (current.length === 0) return { status: 'superseded' };
      current.forEach((name) => setBusy(name, false));
      throw error;
    } finally {
      controllers.delete(id);
    }
  }

  function abort(): void {
    for (const [name, id] of owners) {
      owners.delete(name);
      controllers.get(id)?.abort();
      setBusy(name, false);
    }
    controllers.clear();
  }

  return { refresh, abort, region };
}
