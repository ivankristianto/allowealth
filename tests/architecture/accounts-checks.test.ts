import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('Needs a look wiring', () => {
  it('renders the checks region on the page and in the API partials', () => {
    const page = readFileSync('src/pages/accounts/index.astro', 'utf8');
    const route = readFileSync('src/pages/api/accounts/index.ts', 'utf8');
    const client = readFileSync('src/components/organisms/AccountsPage.client.ts', 'utf8');
    expect(page).toMatch(
      /<IslandRegion name="checks"[\s\S]*?<AccountChecksPartial checks=\{view\.checks\}/
    );
    expect(route).toContain(
      'renderPartials({ notice, summary, checks, list, reconciliation, actions })'
    );
    expect(client).toMatch(/checks: \{\}/);
  });
});
