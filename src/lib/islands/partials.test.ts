import { describe, expect, it } from 'bun:test';
import { parsePartials, renderPartials } from './partials';

describe('island partials', () => {
  it('round-trips named partials and leaves undefined ones out', () => {
    const body = renderPartials({
      summary: '<dl>s</dl>',
      list: undefined,
      pagination: '<nav>p</nav>',
    });

    expect(body).toBe(
      '<!-- PARTIAL:summary -->\n<dl>s</dl>\n<!-- PARTIAL:pagination -->\n<nav>p</nav>'
    );
    expect(parsePartials(body)).toEqual({ summary: '<dl>s</dl>', pagination: '<nav>p</nav>' });
  });

  it('reads hyphenated names and trims whitespace, as the per-page parsers did', () => {
    const body =
      '<!-- PARTIAL:copy-action -->\n  <button>Copy</button>\n\n<!-- PARTIAL:meta -->\n{"a":1}\n';
    expect(parsePartials(body)).toEqual({
      'copy-action': '<button>Copy</button>',
      meta: '{"a":1}',
    });
  });

  it('keeps the first copy of a repeated name and returns nothing for a body without markers', () => {
    expect(parsePartials('<!-- PARTIAL:list -->\nA\n<!-- PARTIAL:list -->\nB')).toEqual({
      list: 'A',
    });
    expect(parsePartials('<p>no markers</p>')).toEqual({});
  });
});
