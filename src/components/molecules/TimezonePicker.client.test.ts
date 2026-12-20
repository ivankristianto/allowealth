import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { buildTimeZoneChoices } from '@/lib/utils/timezone-search';
import { enhanceTimezonePicker } from './TimezonePicker.client';

const ZONES = ['America/New_York', 'Asia/Jakarta', 'Asia/Jayapura', 'Europe/London', 'UTC'];

// Mirrors TimezonePicker.astro closely enough to drive the client code
function renderPicker(value = 'UTC') {
  const window = new Window();
  const document = window.document;
  const choices = buildTimeZoneChoices(ZONES);
  const current = choices.find((choice) => choice.value === value)!;
  const option = (id: string, choice: (typeof choices)[number]) =>
    `<li role="option" id="${id}" aria-selected="${choice.value === value}" data-value="${choice.value}" data-search="${choice.search}">${choice.label}</li>`;
  document.body.innerHTML = `
    <form>
      <label for="tz">Timezone</label>
      <div data-timezone-picker>
        <select id="tz" name="timezone" data-timezone-select>
          ${choices.map((c) => `<option value="${c.value}"${c.value === value ? ' selected' : ''}>${c.label}</option>`).join('')}
        </select>
        <div hidden data-timezone-field>
          <input id="tz-search" role="combobox" aria-expanded="false" aria-controls="tz-listbox" data-timezone-input />
          <button type="button" aria-expanded="false" data-timezone-toggle></button>
        </div>
        <div hidden data-timezone-popup>
          <div id="tz-listbox" role="listbox" data-timezone-listbox>
            <ul role="group" data-timezone-suggested>${option('tz-opt-current', current)}</ul>
            <ul role="group" data-timezone-all>${choices.map((c, i) => option(`tz-opt-${i}`, c)).join('')}</ul>
          </div>
          <p hidden data-timezone-empty>No timezone matches</p>
        </div>
        <p role="status" data-timezone-status></p>
      </div>
    </form>`;
  const root = document.querySelector('[data-timezone-picker]') as unknown as HTMLElement;
  const select = document.querySelector('select') as unknown as HTMLSelectElement;
  // happy-dom ignores `selected` on a later option when parsing innerHTML
  select.value = value;
  const controller = new AbortController();
  enhanceTimezonePicker(root, controller.signal, 'Asia/Jayapura');
  const input = document.querySelector('[data-timezone-input]') as unknown as HTMLInputElement;
  const popup = document.querySelector('[data-timezone-popup]') as unknown as HTMLElement;
  const key = (name: string) =>
    input.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }) as never
    );
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new window.Event('input', { bubbles: true }) as never);
  };
  const visibleValues = () =>
    Array.from(document.querySelectorAll('[data-timezone-all] [role="option"]'))
      .filter((li) => !(li as unknown as HTMLElement).hidden)
      .map((li) => li.getAttribute('data-value'));
  const activeValue = () => {
    const id = input.getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)?.getAttribute('data-value') : null;
  };
  return { document, root, input, select, popup, key, type, visibleValues, activeValue };
}

describe('enhanceTimezonePicker', () => {
  test('swaps the select for the combobox and points the label at it', () => {
    const { document, select, input } = renderPicker();
    expect(select.hidden).toBe(true);
    expect(document.querySelector('[data-timezone-field]')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('label')?.getAttribute('for')).toBe('tz-search');
    expect(input.value).toBe('UTC (UTC+00:00)');
  });

  test('suggests the detected zone at the top', () => {
    const { document } = renderPicker();
    const suggestions = Array.from(
      document.querySelectorAll('[data-timezone-suggested] [role="option"]')
    ).map((li) => li.getAttribute('data-value'));
    expect(suggestions).toEqual(['UTC', 'Asia/Jayapura']);
  });

  test('typing filters, highlights the first match and announces the count', async () => {
    const { input, type, visibleValues, activeValue, document } = renderPicker();
    type('jakarta');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(visibleValues()).toEqual(['Asia/Jakarta']);
    expect(activeValue()).toBe('Asia/Jakarta');
    await Bun.sleep(350);
    expect(document.querySelector('[data-timezone-status]')?.textContent).toBe('1 result');
  });

  test('shows the empty state when nothing matches', () => {
    const { type, document } = renderPicker();
    type('atlantis');
    expect(document.querySelector('[data-timezone-empty]')?.hasAttribute('hidden')).toBe(false);
  });

  test('arrows and Enter pick a zone and update the select', () => {
    const { input, select, type, key, popup } = renderPicker();
    type('asia');
    key('ArrowDown');
    key('Enter');
    expect(select.value).toBe('Asia/Jayapura');
    expect(popup.hidden).toBe(true);
    expect(input.value).toBe('Asia/Jayapura (UTC+09:00)');
  });

  test('Home and End jump to the first and last match', () => {
    const { type, key, activeValue } = renderPicker();
    type('a');
    key('End');
    expect(activeValue()).toBe('UTC');
    key('Home');
    expect(activeValue()).toBe('America/New_York');
  });

  test('Escape closes and restores the saved value', () => {
    const { input, select, type, key, popup } = renderPicker();
    type('london');
    key('Escape');
    expect(popup.hidden).toBe(true);
    expect(select.value).toBe('UTC');
    expect(input.value).toBe('UTC (UTC+00:00)');
  });

  test('Tab leaves without changing the value', () => {
    const { select, type, key, popup } = renderPicker();
    type('london');
    key('Tab');
    expect(popup.hidden).toBe(true);
    expect(select.value).toBe('UTC');
  });

  test('free text never reaches the select', () => {
    const { select, type, key } = renderPicker();
    type('Mars/Olympus');
    key('Enter');
    expect(select.value).toBe('UTC');
  });

  test('clicking an option commits it', () => {
    const { document, select, type } = renderPicker();
    type('new york');
    (document.querySelector('[data-value="America/New_York"]') as unknown as HTMLElement).click();
    expect(select.value).toBe('America/New_York');
  });
});
