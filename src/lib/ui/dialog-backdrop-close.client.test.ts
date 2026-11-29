import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

describe('dialog backdrop close', () => {
  let testWindow: Window;
  let originals: Record<string, unknown>;

  beforeEach(() => {
    originals = {
      window: globalThis.window,
      document: globalThis.document,
      HTMLDialogElement: globalThis.HTMLDialogElement,
    };
    testWindow = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      HTMLDialogElement: testWindow.HTMLDialogElement,
    });
    document.body.innerHTML = `
      <dialog id="closable" data-backdrop-close open><div class="modal-body"><p>Body</p></div></dialog>
      <dialog id="sticky" open><div class="modal-body"><p>Body</p></div></dialog>`;
  });

  afterEach(() => {
    testWindow.close();
    Object.assign(globalThis, originals);
  });

  const press = (target: Element) => {
    target.dispatchEvent(new testWindow.PointerEvent('pointerdown', { bubbles: true }) as never);
    target.dispatchEvent(new testWindow.MouseEvent('click', { bubbles: true }) as never);
  };

  it('closes only opted-in dialogs, and only for clicks on the dialog itself', async () => {
    const { initDialogBackdropClose, isBackdropTarget } =
      await import('./dialog-backdrop-close.client');
    initDialogBackdropClose();
    const closable = document.getElementById('closable') as HTMLDialogElement;
    const sticky = document.getElementById('sticky') as HTMLDialogElement;

    expect(isBackdropTarget(closable)).toBe(true);
    expect(isBackdropTarget(sticky)).toBe(false);

    press(closable.querySelector('p')!);
    expect(closable.open).toBe(true);

    press(sticky);
    expect(sticky.open).toBe(true);

    press(closable);
    expect(closable.open).toBe(false);
  });
});
