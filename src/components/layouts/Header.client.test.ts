import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';

const PAGE = '<h1 data-settings-heading tabindex="-1">Settings</h1>';

describe('Settings heading focus', () => {
  const dom = useHappyDom(PAGE);
  let originalHistory: PropertyDescriptor | undefined;

  beforeEach(async () => {
    originalHistory = Object.getOwnPropertyDescriptor(globalThis, 'history');
    Object.defineProperty(globalThis, 'history', {
      configurable: true,
      value: dom.window().history,
    });
    await import(`./Header.client?test=${crypto.randomUUID()}`);
  });

  afterEach(() => {
    if (originalHistory) Object.defineProperty(globalThis, 'history', originalHistory);
    else delete (globalThis as Record<string, unknown>).history;
  });

  const swap = (event: { from: string; to: string; navigationType: string }) => {
    const newDocument = { documentElement: { dataset: {} as DOMStringMap } };
    const beforeSwap = Object.assign(new (dom.window().Event)('astro:before-swap'), {
      ...event,
      from: new URL(event.from, 'http://localhost'),
      to: new URL(event.to, 'http://localhost'),
      direction: 'forward',
      newDocument,
    });
    document.dispatchEvent(beforeSwap as unknown as Event);
    return newDocument.documentElement.dataset.settingsFocus;
  };

  test('is asked for when Forward returns before Back has left Settings', () => {
    expect(swap({ from: '/settings', to: '/settings', navigationType: 'traverse' })).toBe(
      'heading'
    );
  });

  test('is left alone when Settings reloads itself', () => {
    expect(swap({ from: '/settings', to: '/settings', navigationType: 'replace' })).toBeUndefined();
  });
});
