import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;
const GLOBAL_KEYS = ['window', 'document', 'DOMParser'];

// Same shape as LedgerProjections: a phone list and a desktop grid, each with every year
const ledger = (open: string[] = []) =>
  ['phone', 'desktop']
    .map(
      (list) =>
        `<div data-list="${list}">${['2026', '2027']
          .map((year) => {
            const isOpen = open.includes(`${list}:${year}`) ? ' open' : '';
            return `<details data-ledger-year="${year}"${isOpen}><summary>${year}</summary></details>`;
          })
          .join('')}</div>`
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

  const openCopies = (region: Element) =>
    Array.from(region.querySelectorAll('details[open]')).map(
      (details) =>
        `${details.parentElement?.getAttribute('data-list')}:${details.getAttribute('data-ledger-year')}`
    );

  it('reopens only the copy of a year the reader had open', () => {
    const region = win.document.createElement('div');
    region.innerHTML = ledger(['desktop:2027']);

    renderLedger(region as unknown as HTMLElement, ledger());

    expect(openCopies(region as unknown as Element)).toEqual(['desktop:2027']);
  });

  it('leaves every year closed when none was open', () => {
    const region = win.document.createElement('div');
    region.innerHTML = ledger();

    renderLedger(region as unknown as HTMLElement, ledger());

    expect(openCopies(region as unknown as Element)).toEqual([]);
  });
});
