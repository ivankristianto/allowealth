import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;
const GLOBAL_KEYS = ['window', 'document', 'DOMParser'];

const ledger = (open: string[] = []) =>
  ['2026', '2027']
    .map(
      (year) =>
        `<details data-ledger-year="${year}"${open.includes(year) ? ' open' : ''}><summary>${year}</summary></details>`
    )
    .join('');

describe('renderLedger', () => {
  let saved: Globals;
  let win: Window;
  let renderLedger: typeof import('./ForecastLedger.client').renderLedger;

  beforeAll(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    win = new Window({ url: 'http://localhost/forecast' });
    Object.assign(globalThis as Globals, {
      window: win,
      document: win.document,
      DOMParser: win.DOMParser,
    });
    ({ renderLedger } = await import('./ForecastLedger.client'));
  });

  afterAll(async () => {
    await win.happyDOM.abort();
    Object.assign(globalThis as Globals, saved);
  });

  const openYears = (region: Element) =>
    Array.from(region.querySelectorAll('details[open]'), (details) =>
      details.getAttribute('data-ledger-year')
    );

  it('reopens only the year the reader had open', () => {
    const region = win.document.createElement('div');
    region.innerHTML = ledger(['2027']);

    renderLedger(region as unknown as HTMLElement, ledger());

    expect(openYears(region as unknown as Element)).toEqual(['2027']);
  });

  it('leaves every year closed when none was open', () => {
    const region = win.document.createElement('div');
    region.innerHTML = ledger();

    renderLedger(region as unknown as HTMLElement, ledger());

    expect(openYears(region as unknown as Element)).toEqual([]);
  });
});
