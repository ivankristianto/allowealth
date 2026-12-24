import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import * as realAuthClient from '@/lib/auth/client';
import * as realBrowser from '@/lib/app-lock/browser.client';
import * as realBackdropClose from '@/lib/ui/dialog-backdrop-close.client';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';

let verification: { status: string };
mockModuleForFile('@/lib/auth/client', realAuthClient, () => ({ authClient: {} }));
mockModuleForFile('@/lib/ui/dialog-backdrop-close.client', realBackdropClose, () => ({
  initDialogBackdropClose() {},
}));
mockModuleForFile('@/lib/app-lock/browser.client', realBrowser, () => ({
  appLockRequest: async () => new Response(null, { status: 503 }),
  confirmAppLock: async () => verification,
  requireAppLockWorker: async () => true,
  isAppLockSignOutPending: () => false,
  onAppLockEvent() {},
}));

const LOCKED_DESCRIPTION = 'Server description';

describe('app lock screen', () => {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  let testWindow: Window;
  let online: boolean;
  let load = 0;

  beforeEach(async () => {
    online = true;
    verification = { status: 'cancelled' };
    testWindow = new Window({ url: 'http://localhost/app-lock' });
    const globals = {
      window: testWindow,
      document: testWindow.document,
      navigator: {
        get onLine() {
          return online;
        },
      },
    };
    for (const [key, value] of Object.entries(globals)) {
      saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    document.body.innerHTML = `
      <main data-app-lock data-active-session="true">
        <h1 tabindex="-1" data-app-lock-heading></h1>
        <p data-app-lock-description>${LOCKED_DESCRIPTION}</p>
        <p data-app-lock-status></p>
        <button data-app-lock-cancel hidden></button>
        <button data-app-lock-unlock disabled></button>
        <a data-app-lock-signin hidden></a>
        <button data-app-lock-help></button>
        <button data-app-lock-signout></button>
      </main>
      <dialog data-app-lock-help-dialog>
        <button data-app-lock-recover></button>
        <button data-app-lock-recovery-disable></button>
        <p data-app-lock-help-status></p>
      </dialog>
      <dialog data-app-lock-signout-dialog></dialog>`;
    await import(`./screen.client.ts?load=${++load}`);
  });

  afterEach(async () => {
    await testWindow.happyDOM.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  const find = <T extends HTMLElement>(name: string) =>
    document.querySelector<T>(`[data-app-lock-${name}]`)!;
  const goOnline = (value: boolean) => {
    online = value;
    window.dispatchEvent(new testWindow.Event(value ? 'online' : 'offline') as unknown as Event);
  };

  for (const action of ['recover', 'recovery-disable']) {
    it(`shows a failed ${action} request inside the open help`, async () => {
      find('help').click();
      expect(find<HTMLDialogElement>('help-dialog').open).toBe(true);

      find(action).click();
      await Bun.sleep(0);

      expect(find('help-status').textContent).toStartWith('Could not');
      expect(find<HTMLButtonElement>(action).disabled).toBe(false);

      find<HTMLDialogElement>('help-dialog').close();
      find('help').click();
      expect(find('help-status').textContent).toBe('');
    });
  }

  it('explains inside the help why recovery waits while offline', () => {
    goOnline(false);
    expect(find('help-status').textContent).toContain('offline');
    goOnline(true);
    expect(find('help-status').textContent).toBe('');
  });

  it('returns to the description the server rendered after reconnecting', () => {
    goOnline(false);
    expect(find('description').textContent).not.toBe(LOCKED_DESCRIPTION);
    expect(find<HTMLButtonElement>('unlock').disabled).toBe(true);
    goOnline(true);
    expect(find('description').textContent).toBe(LOCKED_DESCRIPTION);
    expect(find<HTMLButtonElement>('unlock').disabled).toBe(false);
  });

  it('closes the help and leaves only sign-in when the session expires', async () => {
    verification = { status: 'expired' };
    find('unlock').click();
    find('help').click();
    await Bun.sleep(0);

    expect(find<HTMLDialogElement>('help-dialog').open).toBe(false);
    expect(find('signin').hidden).toBe(false);
    for (const control of ['unlock', 'help', 'signout', 'cancel']) {
      expect(find(control).hidden).toBe(true);
    }
    expect(document.activeElement).toBe(find('heading'));
  });
});
