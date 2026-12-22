import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { trackDuplicateWarning } from './duplicate-income-warning.client';

const WARNING =
  '<details data-duplicate-incomes><summary>Incomes</summary><button>Mark completed</button></details>';
const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
const region = () => document.querySelector<HTMLElement>('#region')!;
const details = () => document.querySelector<HTMLDetailsElement>('details');

beforeEach(() => {
  const window = new Window();
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
  document.body.innerHTML = `<a href="/recurring" data-recurring-view="list" aria-current="page">Queue</a><div id="region">${WARNING}</div>`;
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'document', original);
  else Reflect.deleteProperty(globalThis, 'document');
});

describe('trackDuplicateWarning', () => {
  test('keeps an opened warning open and returns focus to its summary', () => {
    details()!.open = true;
    document.querySelector('button')!.focus();
    const restore = trackDuplicateWarning();
    region().innerHTML = WARNING;
    restore();
    expect(details()!.open).toBe(true);
    expect(document.activeElement?.tagName).toBe('SUMMARY');
  });

  test('moves focus to the open view once the last income is gone', () => {
    details()!.open = true;
    document.querySelector('button')!.focus();
    const restore = trackDuplicateWarning();
    region().innerHTML = '';
    restore();
    expect(document.activeElement?.textContent).toBe('Queue');
  });

  test('leaves a closed warning closed and focus alone', () => {
    const restore = trackDuplicateWarning();
    region().innerHTML = WARNING;
    restore();
    expect(details()!.open).toBe(false);
    expect(document.activeElement?.tagName).toBe('BODY');
  });
});
