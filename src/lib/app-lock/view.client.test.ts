import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { initAppLockView } from './view.client';

const BROWSER_GLOBALS = [
  'navigator',
  'location',
  'localStorage',
  'fetch',
  'requestAnimationFrame',
  'getComputedStyle',
] as const;

const VIEWS = [
  { name: 'without App Lock', meta: 'app-lock-check', cover: 'data-app-lock-pending' },
  { name: 'with App Lock unlocked', meta: 'app-lock-view', cover: 'data-app-lock-masked' },
];

describe('focus when the page is covered while the tab is in the background', () => {
  const dom = useHappyDom('');
  const saved = new Map<string, PropertyDescriptor | undefined>();
  let checks = 0;

  beforeEach(() => {
    checks = 0;
    const window = dom.window();
    for (const key of BROWSER_GLOBALS) {
      saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    }
    const worker = Object.assign(new EventTarget(), {
      controller: {
        postMessage: (_message: unknown, ports?: MessagePort[]) => ports?.[0]?.postMessage('ready'),
      },
    });
    const globals = {
      navigator: { onLine: true, serviceWorker: worker },
      location: window.location,
      localStorage: window.localStorage,
      getComputedStyle: window.getComputedStyle.bind(window),
      requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
      fetch: async () => {
        checks += 1;
        return Response.json({ enabled: false });
      },
    };
    for (const [key, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
  });

  afterEach(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  });

  const setBackground = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 200 && !condition(); i++) await Bun.sleep(1);
    expect(condition()).toBe(true);
  };

  async function openView({ meta, cover }: (typeof VIEWS)[number]) {
    document.head.innerHTML = `<meta name="${meta}" content="grant-1">`;
    document.body.innerHTML = '<input id="title"><button id="save">Save</button>';
    initAppLockView();
    const covered = () => document.documentElement.hasAttribute(cover);
    await until(() => !covered() && checks > 0);
    return covered;
  }

  for (const view of VIEWS) {
    test(`${view.name}, focus returns to the field that had it`, async () => {
      const covered = await openView(view);
      const field = document.getElementById('title')!;
      field.focus();

      setBackground(true);
      expect(covered()).toBe(true);
      field.blur();
      setBackground(false);
      await until(() => !covered());

      expect(document.activeElement).toBe(field);
    });

    test(`${view.name}, focus returns once a control still fading in accepts it`, async () => {
      const covered = await openView(view);
      const field = document.getElementById('title')!;
      field.focus();
      setBackground(true);
      field.blur();
      const acceptFocus = field.focus.bind(field);
      let attempts = 0;
      field.focus = (options) => {
        attempts += 1;
        if (attempts > 2) acceptFocus(options);
      };

      setBackground(false);
      await until(() => !covered() && document.activeElement === field);
    });

    test(`${view.name}, focus returns when the browser drops it only after the page shows`, async () => {
      const covered = await openView(view);
      const field = document.getElementById('title')!;
      field.focus();
      setBackground(true);
      field.style.visibility = 'hidden';

      setBackground(false);
      await until(() => !covered());
      field.blur();
      field.style.visibility = 'visible';
      await until(() => document.activeElement === field);
    });

    test(`${view.name}, a control focused meanwhile keeps the focus`, async () => {
      const covered = await openView(view);
      const field = document.getElementById('title')!;
      const button = document.getElementById('save')!;
      field.focus();
      setBackground(true);
      field.blur();
      const acceptFocus = field.focus.bind(field);
      let attempts = 0;
      field.focus = () => void (attempts += 1);
      setBackground(false);
      await until(() => !covered() && attempts > 0);

      button.focus();
      field.focus = (options) => {
        attempts += 1;
        acceptFocus(options);
      };
      const attemptsBefore = attempts;
      await Bun.sleep(20);

      expect(document.activeElement).toBe(button);
      expect(attempts).toBe(attemptsBefore);
    });

    test(`${view.name}, focus waits while the page is covered again`, async () => {
      const covered = await openView(view);
      const field = document.getElementById('title')!;
      field.focus();
      setBackground(true);
      field.blur();
      const acceptFocus = field.focus.bind(field);
      let attempts = 0;
      field.focus = () => void (attempts += 1);
      setBackground(false);
      await until(() => !covered() && attempts > 0);

      setBackground(true);
      const attemptsBefore = attempts;
      await Bun.sleep(20);
      expect(attempts).toBe(attemptsBefore);

      field.focus = acceptFocus;
      setBackground(false);
      await until(() => !covered() && document.activeElement === field);
    });

    test(`${view.name}, nothing takes focus when nothing had it`, async () => {
      const covered = await openView(view);

      setBackground(true);
      setBackground(false);
      await until(() => !covered());

      expect(document.activeElement).toBe(document.body);
    });
  }
});
