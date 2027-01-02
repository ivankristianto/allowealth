import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;
const GLOBAL_KEYS = ['window', 'document', 'DOMParser', 'fetch'];
const OTHER_DEVICE = '<div data-session-item><button data-revoke-session></button></div>';
const THIS_DEVICE = '<div data-session-item>Current</div>';

describe('refreshSessionList', () => {
  const saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
  const win = new Window({ url: 'http://localhost/' });
  let refreshSessionList: typeof import('./security-sessions.client').refreshSessionList;
  let card: HTMLElement;

  const answerWith = (body: string, status = 200) => {
    (globalThis as Globals).fetch = mock(async () => new Response(body, { status }));
  };
  const visible = () => ({
    list: !card.querySelector<HTMLElement>('[data-sessions-list]')!.hidden,
    error: !card.querySelector<HTMLElement>('[data-sessions-error]')!.hidden,
    revokeAll: !card.querySelector<HTMLElement>('[data-revoke-all-action]')!.hidden,
  });

  beforeAll(async () => {
    (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
    Object.assign(globalThis as Globals, {
      window: win,
      document: win.document,
      DOMParser: win.DOMParser,
    });
    ({ refreshSessionList } = await import('./security-sessions.client'));
  });

  beforeEach(() => {
    document.body.innerHTML = `<section>
      <span data-revoke-all-action></span>
      <div data-sessions-list>${THIS_DEVICE}${OTHER_DEVICE}</div>
      <div data-sessions-error hidden>Your sessions could not be loaded.</div>
    </section>`;
    card = document.querySelector('section')!;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  afterAll(async () => {
    await win.happyDOM.abort();
    Object.assign(globalThis as Globals, saved);
  });

  it('replaces the list with the load error, then recovers on retry', async () => {
    answerWith('{"success":false}', 500);
    expect(await refreshSessionList(card)).toBe(false);
    expect(visible()).toEqual({ list: false, error: true, revokeAll: false });

    answerWith(THIS_DEVICE + OTHER_DEVICE);
    expect(await refreshSessionList(card)).toBe(true);
    expect(visible()).toEqual({ list: true, error: false, revokeAll: true });
  });

  it('hides Revoke All Others once only this device is left', async () => {
    answerWith(THIS_DEVICE);
    await refreshSessionList(card);
    expect(visible()).toEqual({ list: true, error: false, revokeAll: false });
  });
});
