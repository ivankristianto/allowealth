/**
 * The `<!-- PARTIAL:name -->` wire format between API routes and island groups.
 * Both sides import it from here so the marker cannot drift.
 */

const MARKER = /<!-- PARTIAL:([\w-]+) -->\n/g;

export function partialMarker(name: string): string {
  return `<!-- PARTIAL:${name} -->`;
}

/** Joins rendered partials into one response body; undefined entries are left out. */
export function renderPartials(parts: Record<string, string | undefined>): string {
  return Object.entries(parts)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([name, html]) => `${partialMarker(name)}\n${html}`)
    .join('\n');
}

/** Splits a response body into its partials, keyed by name. The first copy of a name wins. */
export function parsePartials(html: string): Record<string, string> {
  const markers = Array.from(html.matchAll(MARKER));
  const partials: Record<string, string> = {};

  markers.forEach((marker, index) => {
    const name = marker[1];
    if (name in partials) return;
    const start = (marker.index ?? 0) + marker[0].length;
    const end = markers[index + 1]?.index ?? html.length;
    partials[name] = html.slice(start, end).trim();
  });

  return partials;
}
