/** Enhances each `[data-timezone-picker]` select into a filterable combobox (APG pattern). */

import { getRuntimeTimeZone, normalizeTimeZone } from '@/lib/utils/date';
import { selectTimeZoneOption } from '@/lib/utils/timezone-select.client';
import { buildTimeZoneChoice, matchesTimeZoneQuery } from '@/lib/utils/timezone-search';

const STATUS_DELAY_MS = 300;
const MAX_LIST_PX = 320;
const MIN_POPUP_PX = 200;
const POPUP_GAP_PX = 16;
const POPUP_CHROME_PX = 24;

export function initTimezonePickers(signal: AbortSignal): void {
  document
    .querySelectorAll<HTMLElement>('[data-timezone-picker]')
    .forEach((root) => enhanceTimezonePicker(root, signal));
}

/** Wires one picker; `browserZone` is injectable so tests can pin the detected zone. */
export function enhanceTimezonePicker(
  root: HTMLElement,
  signal: AbortSignal,
  browserZone: string = getRuntimeTimeZone()
): void {
  if (root.dataset.enhanced === 'true') return;
  const select = root.querySelector<HTMLSelectElement>('[data-timezone-select]');
  const field = root.querySelector<HTMLElement>('[data-timezone-field]');
  const input = root.querySelector<HTMLInputElement>('[data-timezone-input]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-timezone-toggle]');
  const popup = root.querySelector<HTMLElement>('[data-timezone-popup]');
  const listbox = root.querySelector<HTMLElement>('[data-timezone-listbox]');
  const suggested = root.querySelector<HTMLElement>('[data-timezone-suggested]');
  const allGroup = root.querySelector<HTMLElement>('[data-timezone-all]');
  const empty = root.querySelector<HTMLElement>('[data-timezone-empty]');
  const status = root.querySelector<HTMLElement>('[data-timezone-status]');
  if (
    !select ||
    !field ||
    !input ||
    !toggle ||
    !popup ||
    !listbox ||
    !suggested ||
    !allGroup ||
    !empty ||
    !status
  )
    return;

  const doc = root.ownerDocument;
  root.dataset.enhanced = 'true';
  select.hidden = true;
  field.hidden = false;
  const label = doc.querySelector<HTMLLabelElement>(`label[for="${select.id}"]`);
  if (label) label.htmlFor = input.id;

  let active: HTMLElement | null = null;
  let isOpen = false;
  let pointerInPopup = false;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const allOptions = () => Array.from(listbox.querySelectorAll<HTMLElement>('[role="option"]'));
  const visibleOptions = () =>
    allOptions().filter((option) => !option.hidden && !option.closest('[hidden]'));
  const committedLabel = () =>
    select.options[select.selectedIndex]?.textContent?.trim() ?? select.value;
  const isKnownZone = (zone: string) =>
    Array.from(select.options).some((option) => option.value === zone) ||
    normalizeTimeZone(zone) !== null;

  function addSuggestion(zone: string, note: string): void {
    if (suggested!.querySelector(`[data-value="${zone}"]`)) return;
    const choice = buildTimeZoneChoice(zone);
    const option = doc.createElement('li');
    option.setAttribute('role', 'option');
    option.id = `${select!.id}-opt-${zone.replace(/[^A-Za-z0-9]/g, '-')}`;
    option.className = allGroup!.querySelector('[role="option"]')?.className ?? '';
    option.dataset.value = zone;
    option.dataset.search = choice.search;
    option.setAttribute('aria-selected', String(zone === select!.value));
    option.textContent = choice.label;
    const noteEl = doc.createElement('span');
    noteEl.className = 'ml-auto pl-3 text-xs font-normal text-ink-muted';
    noteEl.textContent = note;
    option.append(noteEl);
    suggested!.append(option);
  }

  function setActive(option: HTMLElement | null): void {
    active?.removeAttribute('data-active');
    active = option;
    if (option) {
      option.setAttribute('data-active', '');
      input!.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView?.({ block: 'nearest' });
    } else {
      input!.removeAttribute('aria-activedescendant');
    }
  }

  function announce(text: string): void {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status!.textContent = text;
    }, STATUS_DELAY_MS);
  }

  function filter(query: string): number {
    const trimmed = query.trim();
    suggested!.hidden = trimmed !== '' || !suggested!.querySelector('[role="option"]');
    let count = 0;
    for (const option of allGroup!.querySelectorAll<HTMLElement>('[role="option"]')) {
      const match = trimmed === '' || matchesTimeZoneQuery(option.dataset.search ?? '', trimmed);
      option.hidden = !match;
      if (match) count += 1;
    }
    allGroup!.hidden = count === 0;
    empty!.hidden = count > 0;
    return count;
  }

  function setExpanded(expanded: boolean): void {
    isOpen = expanded;
    popup!.hidden = !expanded;
    input!.setAttribute('aria-expanded', String(expanded));
    toggle!.setAttribute('aria-expanded', String(expanded));
  }

  // Fit the list in the visible space so the page never needs a second scroll to reach it
  function place(): void {
    const view = doc.defaultView;
    if (!view) return;
    const rect = field!.getBoundingClientRect();
    const viewportHeight = view.visualViewport?.height ?? view.innerHeight;
    // The sticky header and the phone's bottom nav cover part of the viewport
    const header = doc.querySelector('[data-app-header]')?.getBoundingClientRect();
    const nav = doc.querySelector('[data-bottom-nav]')?.getBoundingClientRect();
    const top = header && header.height > 0 ? Math.max(0, header.bottom) : 0;
    const bottom = nav && nav.height > 0 ? Math.min(viewportHeight, nav.top) : viewportHeight;
    const below = bottom - rect.bottom - POPUP_GAP_PX;
    const above = rect.top - top - POPUP_GAP_PX;
    const flip = below < MIN_POPUP_PX && above > below;
    popup!.dataset.placement = flip ? 'top' : 'bottom';
    const room = Math.max(MIN_POPUP_PX, flip ? above : below) - POPUP_CHROME_PX;
    listbox!.style.maxHeight = `${Math.min(MAX_LIST_PX, room)}px`;
  }

  function open(): void {
    if (isOpen) return;
    filter('');
    // On a phone the keyboard covers the lower half; lift the field so its list stays visible
    if (doc.defaultView?.matchMedia('(max-width: 639px)').matches) {
      root.scrollIntoView?.({ block: 'start' });
    }
    setExpanded(true);
    place();
  }

  function close(): void {
    if (!isOpen) return;
    setExpanded(false);
    setActive(null);
    clearTimeout(statusTimer);
    status!.textContent = '';
    input!.value = committedLabel();
  }

  function selectedOptionInList(): HTMLElement | null {
    return (
      visibleOptions().find((option) => option.getAttribute('aria-selected') === 'true') ?? null
    );
  }

  function move(step: 1 | -1): void {
    const options = visibleOptions();
    if (options.length === 0) return;
    const index = active ? options.indexOf(active) : -1;
    const next =
      index === -1
        ? (selectedOptionInList() ?? (step === 1 ? options[0] : options[options.length - 1]))
        : options[Math.min(Math.max(index + step, 0), options.length - 1)];
    setActive(next);
  }

  function commit(option: HTMLElement): void {
    const zone = option.dataset.value ?? '';
    if (!isKnownZone(zone)) return;
    selectTimeZoneOption(select!, zone);
    close();
  }

  function syncFromSelect(): void {
    const zone = select!.value;
    if (zone && !allOptions().some((option) => option.dataset.value === zone)) {
      addSuggestion(zone, 'Selected');
    }
    for (const option of allOptions()) {
      option.setAttribute('aria-selected', String(option.dataset.value === zone));
    }
    if (!isOpen) input!.value = committedLabel();
  }

  if (browserZone && browserZone !== select.value && isKnownZone(browserZone)) {
    addSuggestion(browserZone, 'This device');
  }
  syncFromSelect();

  select.addEventListener('change', syncFromSelect, { signal });

  input.addEventListener('focus', () => input.select(), { signal });
  input.addEventListener(
    'click',
    () => {
      if (!isOpen) open();
    },
    { signal }
  );
  input.addEventListener(
    'input',
    () => {
      open();
      const count = filter(input.value);
      setActive(input.value.trim() === '' ? null : (visibleOptions()[0] ?? null));
      announce(count === 0 ? 'No timezone matches' : `${count} result${count === 1 ? '' : 's'}`);
    },
    { signal }
  );

  input.addEventListener(
    'keydown',
    (event) => {
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp': {
          event.preventDefault();
          const wasOpen = isOpen;
          open();
          if (!event.altKey || wasOpen) move(event.key === 'ArrowDown' ? 1 : -1);
          break;
        }
        case 'Home':
        case 'End': {
          if (!isOpen) return;
          event.preventDefault();
          const options = visibleOptions();
          setActive((event.key === 'Home' ? options[0] : options[options.length - 1]) ?? null);
          break;
        }
        case 'Enter':
          if (!isOpen) return;
          event.preventDefault();
          if (active) commit(active);
          else close();
          break;
        case 'Escape':
          if (isOpen) {
            // Keep a surrounding dialog or drawer open; Escape here only closes the list
            event.preventDefault();
            event.stopPropagation();
            close();
          } else {
            input.value = committedLabel();
          }
          break;
        case 'Tab':
          close();
          break;
      }
    },
    { signal }
  );

  toggle.addEventListener(
    'click',
    () => {
      if (isOpen) {
        close();
      } else {
        open();
        setActive(selectedOptionInList());
      }
      input.focus({ preventScroll: true });
    },
    { signal }
  );

  // Pointer presses inside the list must not count as leaving the field
  popup.addEventListener(
    'pointerdown',
    () => {
      pointerInPopup = true;
    },
    { signal }
  );
  popup.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
  popup.addEventListener(
    'click',
    (event) => {
      pointerInPopup = false;
      const option = (event.target as Element).closest<HTMLElement>('[role="option"]');
      if (option) commit(option);
    },
    { signal }
  );

  root.addEventListener(
    'focusout',
    (event) => {
      if (pointerInPopup) return;
      if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
      close();
    },
    { signal }
  );

  // The phone keyboard shrinks the visual viewport after the list opens
  doc.defaultView?.visualViewport?.addEventListener(
    'resize',
    () => {
      if (isOpen) place();
    },
    { signal }
  );

  doc.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Node && root.contains(event.target)) return;
      pointerInPopup = false;
      close();
    },
    { signal }
  );
}
