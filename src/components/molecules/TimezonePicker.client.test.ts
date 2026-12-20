import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { buildTimeZoneChoices } from '@/lib/utils/timezone-search';
import { enhanceTimezonePicker } from './TimezonePicker.client';

const ZONES = [
  'Africa/Abidjan',
  'America/New_York',
  'Antarctica/Vostok',
  'Asia/Calcutta',
  'Asia/Jakarta',
  'Asia/Jayapura',
  'Asia/Tokyo',
  'Europe/London',
  'UTC',
];

// Mirrors TimezonePicker.astro: the server renders the select, the client builds the list
function renderPicker({
  value = 'UTC',
  browserZone = 'Asia/Jayapura',
  clock = { now: new Date('2027-01-15T12:00:00Z') },
} = {}) {
  const window = new Window();
  const document = window.document;
  const options = buildTimeZoneChoices(ZONES, clock.now)
    .map(
      (c) => `<option value="${c.value}"${c.value === value ? ' selected' : ''}>${c.label}</option>`
    )
    .join('');
  document.body.innerHTML = `
    <form>
      <label for="tz">Timezone</label>
      <div data-timezone-picker>
        <select id="tz" name="timezone" data-timezone-select>${options}</select>
        <div hidden data-timezone-field>
          <input id="tz-search" role="combobox" aria-expanded="false" data-timezone-input />
          <button type="button" aria-expanded="false" aria-label="Show timezones" data-timezone-toggle></button>
        </div>
        <div hidden data-timezone-popup>
          <div id="tz-listbox" role="listbox" data-timezone-listbox></div>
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
  enhanceTimezonePicker(root, controller.signal, { browserZone, now: () => clock.now });
  const input = document.querySelector('[data-timezone-input]') as unknown as HTMLInputElement;
  const popup = document.querySelector('[data-timezone-popup]') as unknown as HTMLElement;
  const toggle = document.querySelector('[data-timezone-toggle]') as unknown as HTMLElement;
  const fire = (
    target: { dispatchEvent(event: never): boolean },
    type: string,
    init: object = {}
  ) => target.dispatchEvent(new window.Event(type, { bubbles: true, ...init }) as never);
  const key = (name: string) =>
    input.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }) as never
    );
  const type = (text: string) => {
    input.value = text;
    fire(input, 'input');
  };
  const values = (selector = '[role="option"]') =>
    Array.from(document.querySelectorAll(selector)).map((el) => el.getAttribute('data-value'));
  const activeValue = () => {
    const id = input.getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)?.getAttribute('data-value') : null;
  };
  return {
    window,
    document,
    root,
    input,
    select,
    popup,
    toggle,
    fire,
    key,
    type,
    values,
    activeValue,
  };
}

describe('enhanceTimezonePicker', () => {
  test('swaps the select for the combobox and points the label at it', () => {
    const { document, select, input } = renderPicker();
    expect(select.hidden).toBe(true);
    expect(document.querySelector('[data-timezone-field]')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('label')?.getAttribute('for')).toBe('tz-search');
    expect(input.value).toBe('UTC (UTC+00:00)');
  });

  test('builds the list on open, saved and detected zones first', () => {
    const { input, fire, values, document } = renderPicker();
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    fire(input, 'click');
    expect(values('[role="group"]:first-child [role="option"]')).toEqual(['UTC', 'Asia/Jayapura']);
    expect(values('[role="group"]:last-child [role="option"]')).toEqual(ZONES);
  });

  test('marks only one row selected when the saved zone is listed twice', () => {
    const { input, fire, document } = renderPicker();
    fire(input, 'click');
    expect(document.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  });

  test('typing ranks matches and highlights the best one', async () => {
    const { type, values, activeValue, document, input } = renderPicker();
    type('tok');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(values()).toEqual(['Asia/Tokyo', 'Antarctica/Vostok']);
    expect(activeValue()).toBe('Asia/Tokyo');
    await Bun.sleep(350);
    expect(document.querySelector('[data-timezone-status]')?.textContent).toBe('2 results');
  });

  test('"utc" then Enter picks UTC, not the first zone alphabetically', () => {
    const { select, type, key } = renderPicker({ value: 'Asia/Jakarta' });
    type('utc');
    key('Enter');
    expect(select.value).toBe('UTC');
  });

  test('the current name of a renamed zone finds and saves the listed ID', () => {
    const { select, input, type, key } = renderPicker();
    type('kolkata');
    key('Enter');
    expect(select.value).toBe('Asia/Calcutta');
    expect(input.value).toBe('Asia/Kolkata (UTC+05:30)');
  });

  test('the detected zone uses the listed spelling', () => {
    const { input, fire, values } = renderPicker({ browserZone: 'Asia/Kolkata' });
    fire(input, 'click');
    expect(values('[role="group"]:first-child [role="option"]')).toEqual(['UTC', 'Asia/Calcutta']);
  });

  test('shows the empty state when nothing matches', () => {
    const { type, document } = renderPicker();
    type('atlantis');
    expect(document.querySelector('[data-timezone-empty]')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
  });

  test('arrows and Enter pick a zone and update the select', () => {
    const { input, select, type, key, popup } = renderPicker();
    type('asia');
    key('ArrowDown');
    key('Enter');
    expect(select.value).toBe('Asia/Jakarta');
    expect(popup.hidden).toBe(true);
    expect(input.value).toBe('Asia/Jakarta (UTC+07:00)');
  });

  test('Home and End jump to the first and last match', () => {
    const { type, key, activeValue } = renderPicker();
    type('a');
    key('End');
    expect(activeValue()).toBe('UTC');
    key('Home');
    expect(activeValue()).toBe('Africa/Abidjan');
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

  test('the toggle label follows the open state', () => {
    const { toggle, input, fire, key } = renderPicker();
    fire(input, 'click');
    expect(toggle.getAttribute('aria-label')).toBe('Hide timezones');
    key('Escape');
    expect(toggle.getAttribute('aria-label')).toBe('Show timezones');
  });

  test('blurring after a touch scroll in the list closes it', async () => {
    const { document, popup, input, root, fire } = renderPicker();
    fire(input, 'click');
    fire(popup, 'pointerdown');
    fire(root, 'focusout');
    expect(popup.hidden).toBe(false);
    fire(document, 'pointercancel');
    await Bun.sleep(10);
    expect(popup.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });

  test('blurring without a press closes the list', () => {
    const { popup, input, root, fire } = renderPicker();
    fire(input, 'click');
    fire(root, 'focusout');
    expect(popup.hidden).toBe(true);
  });

  test('reopening after a daylight saving change shows the new offset', () => {
    const clock = { now: new Date('2027-03-14T06:30:00Z') };
    const { input, fire, key, document } = renderPicker({ clock });
    const newYork = () =>
      document.querySelector('[role="group"]:last-child [data-value="America/New_York"]')
        ?.textContent;
    fire(input, 'click');
    expect(newYork()).toBe('America/New York (UTC-05:00)');
    key('Escape');
    clock.now = new Date('2027-03-14T07:30:00Z');
    fire(input, 'click');
    expect(newYork()).toBe('America/New York (UTC-04:00)');
  });
});
