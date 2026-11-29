import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

describe('rowTapTarget', () => {
  let testWindow: Window;
  let originals: Record<string, unknown>;

  beforeEach(() => {
    originals = { window: globalThis.window, document: globalThis.document };
    testWindow = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, { window: testWindow, document: testWindow.document });
    document.body.innerHTML = `
      <div id="scope">
        <article data-transaction-card>
          <div data-swipe-content>
            <label><input type="checkbox" data-bulk-select="t1" /></label>
            <p id="text">Milk</p>
            <button id="menu" data-row-menu-trigger data-row-sheet-open="m">More</button>
            <dialog id="m" data-row-sheet>
              <p id="sheet-title">Milk</p>
              <button id="edit" data-sheet-action>Edit</button>
            </dialog>
          </div>
        </article>
      </div>`;
    // happy-dom lays nothing out; treat every element as rendered.
    testWindow.HTMLElement.prototype.getClientRects = function () {
      return [{}] as never;
    };
  });

  afterEach(() => {
    testWindow.close();
    Object.assign(globalThis, originals);
  });

  const el = (id: string) => document.getElementById(id) as unknown as Element;

  it('opens the row menu for a tap on plain row content', async () => {
    const { rowTapTarget } = await import('./TransactionRowTap.client');
    expect(rowTapTarget(el('text'))).toBe(el('menu') as HTMLElement);
  });

  it('leaves taps on the row’s own controls alone', async () => {
    const { rowTapTarget } = await import('./TransactionRowTap.client');
    expect(rowTapTarget(el('menu'))).toBeNull();
    expect(rowTapTarget(el('edit'))).toBeNull();
    expect(rowTapTarget(el('sheet-title'))).toBeNull();
    expect(rowTapTarget(document.querySelector('input') as unknown as Element)).toBeNull();
  });

  it('toggles the checkbox instead in select mode', async () => {
    const { rowTapTarget } = await import('./TransactionRowTap.client');
    el('scope').setAttribute('data-select-mode', 'true');
    expect(rowTapTarget(el('text'))).toBe(
      document.querySelector('input') as unknown as HTMLElement
    );
  });

  it('does nothing while the row is swiped open', async () => {
    const { rowTapTarget } = await import('./TransactionRowTap.client');
    (document.querySelector('[data-swipe-content]') as HTMLElement).style.transform =
      'translateX(-128px)';
    expect(rowTapTarget(el('text'))).toBeNull();
  });

  it('opens the sheet as a modal and focuses its trigger first, so focus returns there', async () => {
    const { openRowSheet } = await import('./TransactionRowTap.client');
    const sheet = el('m') as HTMLDialogElement;
    let opened = 0;
    sheet.showModal = () => {
      opened += 1;
      sheet.setAttribute('open', '');
    };

    openRowSheet(el('menu') as HTMLElement);
    expect(opened).toBe(1);
    expect(document.activeElement).toBe(el('menu'));

    // A second open (the native command after the click handler) does nothing
    openRowSheet(el('menu') as HTMLElement);
    expect(opened).toBe(1);
  });

  it('closes the sheet when an action is chosen', async () => {
    const { closeSheetForAction } = await import('./TransactionRowTap.client');
    const sheet = el('m') as HTMLDialogElement;
    let closed = 0;
    sheet.close = () => {
      closed += 1;
    };

    closeSheetForAction(el('sheet-title'));
    expect(closed).toBe(0);
    closeSheetForAction(el('edit'));
    expect(closed).toBe(1);
  });
});
