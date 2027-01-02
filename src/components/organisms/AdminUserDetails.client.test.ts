import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('user deactivation opens on first visit and after returning through Astro navigation', async () => {
  const win = new Window({ url: 'http://localhost/admin/users' });
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });

  try {
    for (const userId of ['first', 'second']) {
      const body = win.document.createElement('body');
      body.innerHTML = `
        <div data-testid="admin-user-details">
          <button data-deactivate-btn data-user-id="${userId}" disabled>Deactivate</button>
        </div>
        <dialog id="deactivate-user-modal"><button data-confirm-deactivate>Confirm</button></dialog>
      `;
      win.document.body.replaceWith(body);
      if (userId === 'first') {
        await import('./AdminUserDetails.client');
        win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
      } else {
        win.document.dispatchEvent(new win.Event('astro:page-load'));
      }
      const button = win.document.querySelector('button')!;
      expect(button.disabled).toBe(false);
      button.click();
      expect(win.document.querySelector('dialog')!.open).toBe(true);

      win.document.querySelector('dialog')!.close();
    }
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    await win.happyDOM.abort();
  }
});
