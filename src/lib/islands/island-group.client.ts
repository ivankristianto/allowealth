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
  /** Replaces the default swap of the region's contents, e.g. to animate rows in. Runs once per copy of the region. */
  render?: (region: HTMLElement, html: string) => void;
}

export interface IslandGroupConfig<Name extends string> {
  endpoint: string;
  /** Keyed by partial name; each matches an `<IslandRegion name>` on the page. */
  regions: Record<Name, IslandRegionConfig>;
  /** Sent as `currency` on every request, so no page can forget it. */
  currency: () => Currency;
  root?: ParentNode;
  requireAll?: boolean;
}

export interface RefreshOptions<Name extends string> {
  /** Defaults to every region in the group. */
  regions?: Name[];
  /** Defaults to `all`. */
  partial?: string;
  /** Another route that renders the same regions, such as a second view of one table. */
  endpoint?: string;
}

export type RefreshResult =
  { status: 'rendered'; partials: Record<string, string> } | { status: 'superseded' };

export interface IslandGroup<Name extends string> {
  /** Fetches the regions' partials and swaps them in. Throws only if this is still the latest request. */
  refresh(params: URLSearchParams, options?: RefreshOptions<Name>): Promise<RefreshResult>;
  abort(): void;
  region(name: Name): HTMLElement | null;
}

/** No content yet, or only the partial's empty state (marked `data-island-empty`). */
function isEmpty(region: HTMLElement): boolean {
  return region.childElementCount === 0 || region.querySelector('[data-island-empty]') !== null;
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

  // A layout can paint one region twice, such as a header slot that also renders at the top of main on phones
  function elements(name: Name): HTMLElement[] {
    return Array.from(root().querySelectorAll<HTMLElement>(`[data-island-region="${name}"]`));
  }

  function region(name: Name): HTMLElement | null {
    return elements(name)[0] ?? null;
  }

  // Attributes on the wrapper only: a hidden class on responsive markup inside fights md:grid and friends.
  function setBusy(name: Name, busy: boolean): void {
    if (config.regions[name].busy === false) return;
    const regions = elements(name);
    regions.forEach((element) => {
      element.inert = busy;
      if (busy) element.setAttribute('aria-busy', 'true');
      else element.removeAttribute('aria-busy');
    });
    root()
      .querySelectorAll<HTMLElement>(`[data-island-skeleton="${name}"]`)
      .forEach((skeleton) => {
        if (skeleton.dataset.islandSkeletonMode !== 'empty') {
          skeleton.hidden = !busy;
          return;
        }
        // Old rows stay in place, dimmed; with none to keep, the skeleton takes the region's place
        const standIn = busy && regions.every(isEmpty);
        skeleton.hidden = !standIn;
        regions.forEach((element) => (element.hidden = standIn));
      });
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
      const response = await csrfFetch(
        `${options.endpoint ?? config.endpoint}?${query.toString()}`,
        {
          headers: { Accept: 'text/html' },
          signal: controller.signal,
        }
      );
      if (!response.ok) {
        const message = await response.text().catch(() => '');
        throw new Error(message || `HTTP error ${response.status}`);
      }
      const partials = parsePartials(await response.text());

      const current = owned();
      if (current.length === 0) return { status: 'superseded' };
      if (
        config.requireAll &&
        (current.length !== names.length || current.some((name) => !(name in partials)))
      ) {
        if (current.length !== names.length) {
          current.forEach((name) => setBusy(name, false));
          return { status: 'superseded' };
        }
        throw new Error('The response did not contain all requested regions.');
      }
      current.forEach((name) => {
        const html = partials[name];
        if (html === undefined) return;
        const render = config.regions[name].render ?? replaceWithSanitizedHtml;
        elements(name).forEach((element) => render(element, html));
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
