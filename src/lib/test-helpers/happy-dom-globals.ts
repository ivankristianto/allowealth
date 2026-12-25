import { afterEach, beforeEach } from 'bun:test';
import { Window } from 'happy-dom';

const GLOBALS = [
  'window',
  'document',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLDialogElement',
  'HTMLSelectElement',
  'HTMLFormElement',
  'FormData',
  'Event',
  'CustomEvent',
] as const;

export function useHappyDom(html: string): { window: () => Window } {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  let current: Window;
  beforeEach(() => {
    for (const key of GLOBALS) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    current = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: current,
      document: current.document,
      HTMLElement: current.HTMLElement,
      HTMLInputElement: current.HTMLInputElement,
      HTMLDialogElement: current.HTMLDialogElement,
      HTMLSelectElement: current.HTMLSelectElement,
      HTMLFormElement: current.HTMLFormElement,
      FormData: current.FormData,
      Event: current.Event,
      CustomEvent: current.CustomEvent,
    });
    current.document.body.innerHTML = html;
  });
  afterEach(async () => {
    await current.happyDOM.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  });
  return { window: () => current };
}
