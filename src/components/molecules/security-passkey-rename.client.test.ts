import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import * as realAuthClient from '@/lib/auth/client';
import * as realToastStore from '@/lib/stores/toastStore';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';

type SaveResult = { error: { message?: string } | null };

const updatePasskey = mock(async (_input: { id: string; name: string }): Promise<SaveResult> => ({
  error: null,
}));
const addToast = mock((_message: string, _type: string) => {});
mockModuleForFile('@/lib/auth/client', realAuthClient, () => ({
  authClient: { passkey: { updatePasskey } },
}));
mockModuleForFile('@/lib/stores/toastStore', realToastStore, () => ({ addToast }));

const { attachPasskeyRename } = await import('./security-passkey-rename.client');

const GLOBALS = ['document', 'HTMLElement', 'CSS'] as const;
const originals = GLOBALS.map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
);

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

function row(id: string, name: string): string {
  return `<button data-action="rename-passkey" data-passkey-id="${id}" data-passkey-name="${name}"></button>`;
}

describe('attachPasskeyRename', () => {
  let window: Window;
  let list: HTMLElement;
  let modal: HTMLDialogElement;
  let input: HTMLInputElement;
  let errorSlot: HTMLElement;
  const refreshList = mock(async () => {});

  const opener = (id: string) => list.querySelector<HTMLElement>(`[data-passkey-id="${id}"]`)!;

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  async function save(name: string): Promise<void> {
    input.value = name;
    const event = new window.Event('submit', { bubbles: true, cancelable: true });
    modal.querySelector('form')!.dispatchEvent(event as unknown as Event);
    await flush();
  }

  beforeEach(() => {
    window = new Window();
    for (const name of GLOBALS) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: window[name],
      });
    }
    window.document.body.innerHTML = `
      <div id="passkeys-list">${row('pk-1', 'Passkey')}${row('pk-2', 'Old laptop')}</div>
      <dialog id="rename-passkey-modal">
        <form data-rename-passkey-form>
          <input name="name" />
          <p data-field-error="name" hidden></p>
          <button type="button" data-cancel-rename-passkey></button>
          <button type="submit" data-submit-rename-passkey>Save</button>
        </form>
      </dialog>`;
    list = document.querySelector<HTMLElement>('#passkeys-list')!;
    modal = document.querySelector('dialog')!;
    input = modal.querySelector('input')!;
    errorSlot = modal.querySelector<HTMLElement>('[data-field-error]')!;
    updatePasskey.mockReset();
    updatePasskey.mockImplementation(async () => ({ error: null }));
    addToast.mockClear();
    refreshList.mockReset();
    refreshList.mockImplementation(async () => {
      list.innerHTML = row('pk-1', 'Passkey') + row('pk-2', 'Work phone');
    });
    attachPasskeyRename(list, refreshList, new AbortController().signal);
  });

  it('opens with the current name and saves the trimmed one, then reloads the list', async () => {
    opener('pk-2').click();
    expect(modal.open).toBe(true);
    expect(input.value).toBe('Old laptop');

    await save('  Work phone ');

    expect(updatePasskey).toHaveBeenCalledWith({ id: 'pk-2', name: 'Work phone' });
    expect(modal.open).toBe(false);
    expect(opener('pk-2').dataset.passkeyName).toBe('Work phone');
  });

  it('sends nothing on Cancel, and reopens with the stored name', () => {
    opener('pk-2').click();
    input.value = 'Unsaved';
    modal.querySelector<HTMLElement>('[data-cancel-rename-passkey]')!.click();

    expect(modal.open).toBe(false);
    expect(updatePasskey).not.toHaveBeenCalled();
    opener('pk-2').click();
    expect(input.value).toBe('Old laptop');
  });

  it('refuses a blank name before it reaches the server', async () => {
    opener('pk-2').click();
    await save('   ');

    expect(updatePasskey).not.toHaveBeenCalled();
    expect(errorSlot.textContent).toBe('Enter a name');
    expect(modal.open).toBe(true);
  });

  for (const [label, failure, message] of [
    [
      'a server error',
      async () => ({ error: { message: 'Passkey not found' } }),
      'Passkey not found',
    ],
    [
      'a lost connection',
      async () => {
        throw new TypeError('Failed to fetch');
      },
      'Could not rename the passkey. Please try again.',
    ],
  ] as Array<[string, () => Promise<SaveResult>, string]>) {
    it(`keeps the typed name and explains ${label}`, async () => {
      updatePasskey.mockImplementation(failure);
      opener('pk-2').click();
      await save('Work phone');

      expect(modal.open).toBe(true);
      expect(input.value).toBe('Work phone');
      expect(errorSlot.textContent).toBe(message);
      expect(errorSlot.hidden).toBe(false);
      expect(refreshList).not.toHaveBeenCalled();
    });
  }

  it('leaves a second rename alone when an earlier save finishes late', async () => {
    let finishFirst!: (result: SaveResult) => void;
    updatePasskey.mockImplementation(() => new Promise((resolve) => (finishFirst = resolve)));
    opener('pk-2').click();
    const firstSave = save('Work phone');
    modal.close();
    opener('pk-1').click();
    input.value = 'Tablet';

    finishFirst({ error: { message: 'Passkey not found' } });
    await firstSave;
    await flush();

    expect(modal.open).toBe(true);
    expect(input.value).toBe('Tablet');
    expect(errorSlot.textContent).toBe('');
    expect(addToast).toHaveBeenCalledWith('Passkey not found', 'error');
  });
});
