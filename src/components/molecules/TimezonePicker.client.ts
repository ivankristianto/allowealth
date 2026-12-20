/** Enhances each `[data-timezone-picker]` select into a filterable combobox (APG pattern). */

import { getRuntimeTimeZone, normalizeTimeZone } from '@/lib/utils/date';
import { selectTimeZoneOption } from '@/lib/utils/timezone-select.client';
import {
  buildTimeZoneChoice,
  buildTimeZoneChoices,
  isSameTimeZone,
  rankTimeZoneChoices,
  type TimeZoneChoice,
} from '@/lib/utils/timezone-search';

const STATUS_DELAY_MS = 300;
// Rebuild labels when the list reopens after this long, so an open tab follows offset changes
const CHOICES_STALE_MS = 10 * 60 * 1000;
const MAX_LIST_PX = 320;
const MIN_POPUP_PX = 200;
const POPUP_GAP_PX = 16;
const POPUP_CHROME_PX = 24;

const OPTION_CLASS =
  'flex min-h-11 cursor-pointer touch-manipulation items-center rounded-lg px-3 py-2 text-base text-ink wrap-anywhere aria-selected:font-semibold hover:bg-surface-raised data-active:bg-surface-strong data-active:ring-2 data-active:ring-inset data-active:ring-accent';
const GROUP_LABEL_CLASS = 'px-3 pb-1 pt-2 text-xs font-semibold text-ink-muted';
const NOTE_CLASS = 'ml-auto pl-3 text-xs font-normal text-ink-muted';

export function initTimezonePickers(signal: AbortSignal): void {
  document
    .querySelectorAll<HTMLElement>('[data-timezone-picker]')
    .forEach((root) => enhanceTimezonePicker(root, signal));
}

interface PickerOptions {
  /** The browser's zone; injectable so tests can pin it */
  browserZone?: string;
  /** Clock for offset labels; injectable so tests can cross a daylight saving change */
  now?: () => Date;
}

export function enhanceTimezonePicker(
  root: HTMLElement,
  signal: AbortSignal,
  { browserZone = getRuntimeTimeZone(), now = () => new Date() }: PickerOptions = {}
): void {
  if (root.dataset.enhanced === 'true') return;
  const select = root.querySelector<HTMLSelectElement>('[data-timezone-select]');
  const field = root.querySelector<HTMLElement>('[data-timezone-field]');
  const input = root.querySelector<HTMLInputElement>('[data-timezone-input]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-timezone-toggle]');
  const popup = root.querySelector<HTMLElement>('[data-timezone-popup]');
  const listbox = root.querySelector<HTMLElement>('[data-timezone-listbox]');
  const empty = root.querySelector<HTMLElement>('[data-timezone-empty]');
  const status = root.querySelector<HTMLElement>('[data-timezone-status]');
  if (!select || !field || !input || !toggle || !popup || !listbox || !empty || !status) return;

  const doc = root.ownerDocument;
  root.dataset.enhanced = 'true';
  select.hidden = true;
  field.hidden = false;
  const label = doc.querySelector<HTMLLabelElement>(`label[for="${select.id}"]`);
  if (label) label.htmlFor = input.id;

  const savedZone =
    Array.from(select.options).find((option) => option.defaultSelected)?.value ?? select.value;
  let choices: TimeZoneChoice[] = [];
  let choicesBuiltAt = Number.NEGATIVE_INFINITY;
  let active: HTMLElement | null = null;
  let isOpen = false;
  let pointerInPopup = false;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const isKnownZone = (zone: string) =>
    Array.from(select.options).some((option) => option.value === zone) ||
    normalizeTimeZone(zone) !== null;
  // The select's own spelling of the browser's zone, so a pick submits the ID the list uses
  const detectedZone = (() => {
    const listed = Array.from(select.options).find((option) =>
      isSameTimeZone(option.value, browserZone)
    );
    if (listed) return listed.value;
    return browserZone && normalizeTimeZone(browserZone) !== null ? browserZone : null;
  })();

  function currentChoices(): TimeZoneChoice[] {
    const time = now();
    if (time.getTime() - choicesBuiltAt > CHOICES_STALE_MS) {
      choices = buildTimeZoneChoices(
        Array.from(select!.options).map((option) => option.value),
        time
      );
      choicesBuiltAt = time.getTime();
    }
    return choices;
  }

  function choiceFor(zone: string): TimeZoneChoice {
    return (
      currentChoices().find((choice) => choice.value === zone) ?? buildTimeZoneChoice(zone, now())
    );
  }

  const committedLabel = () => choiceFor(select.value).label;

  function suggestions(): { choice: TimeZoneChoice; note: string }[] {
    const list = [{ choice: choiceFor(savedZone), note: 'Saved' }];
    if (detectedZone && !isSameTimeZone(detectedZone, savedZone)) {
      list.push({ choice: choiceFor(detectedZone), note: 'This device' });
    }
    return list;
  }

  function optionElement(choice: TimeZoneChoice, id: string, note?: string): HTMLElement {
    const option = doc.createElement('div');
    option.setAttribute('role', 'option');
    option.id = id;
    option.className = OPTION_CLASS;
    option.dataset.value = choice.value;
    option.textContent = choice.label;
    if (note) {
      const noteEl = doc.createElement('span');
      noteEl.className = NOTE_CLASS;
      noteEl.textContent = note;
      option.append(noteEl);
    }
    return option;
  }

  function groupElement(key: string, title: string, options: HTMLElement[]): HTMLElement {
    const group = doc.createElement('div');
    group.setAttribute('role', 'group');
    const heading = doc.createElement('div');
    heading.setAttribute('role', 'presentation');
    heading.id = `${select!.id}-group-${key}`;
    heading.className = GROUP_LABEL_CLASS;
    heading.textContent = title;
    group.setAttribute('aria-labelledby', heading.id);
    group.append(heading, ...options);
    return group;
  }

  /** Renders the list for `query`, best match first; returns the number of matches. */
  function render(query: string): number {
    const trimmed = query.trim();
    const groups: HTMLElement[] = [];
    let count: number;
    if (trimmed === '') {
      const all = currentChoices();
      count = all.length;
      groups.push(
        groupElement(
          'suggested',
          'Suggested',
          suggestions().map(({ choice, note }, index) =>
            optionElement(choice, `${select!.id}-suggested-${index}`, note)
          )
        ),
        groupElement(
          'all',
          'All timezones',
          all.map((choice, index) => optionElement(choice, `${select!.id}-opt-${index}`))
        )
      );
    } else {
      const matches = rankTimeZoneChoices(currentChoices(), trimmed);
      count = matches.length;
      if (count > 0) {
        groups.push(
          groupElement(
            'matches',
            'Matches',
            matches.map((choice, index) => optionElement(choice, `${select!.id}-match-${index}`))
          )
        );
      }
    }
    listbox!.replaceChildren(...groups);
    // One row carries the selection, as in the APG examples, even when the zone is listed twice
    const selected = options().find((option) => option.dataset.value === select!.value);
    for (const option of options())
      option.setAttribute('aria-selected', String(option === selected));
    active = null;
    input!.removeAttribute('aria-activedescendant');
    empty!.hidden = count > 0;
    return count;
  }

  const options = () => Array.from(listbox.querySelectorAll<HTMLElement>('[role="option"]'));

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

  function setExpanded(expanded: boolean): void {
    isOpen = expanded;
    popup!.hidden = !expanded;
    input!.setAttribute('aria-expanded', String(expanded));
    toggle!.setAttribute('aria-expanded', String(expanded));
    toggle!.setAttribute('aria-label', expanded ? 'Hide timezones' : 'Show timezones');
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

  function open(query = ''): number {
    const count = render(query);
    if (!isOpen) {
      // On a phone the keyboard covers the lower half; lift the field so its list stays visible
      if (doc.defaultView?.matchMedia('(max-width: 639px)').matches) {
        root.scrollIntoView?.({ block: 'start' });
      }
      setExpanded(true);
      place();
    }
    return count;
  }

  function close(): void {
    if (!isOpen) return;
    setExpanded(false);
    setActive(null);
    pointerInPopup = false;
    clearTimeout(statusTimer);
    status!.textContent = '';
    input!.value = committedLabel();
  }

  function selectedOption(): HTMLElement | null {
    return options().find((option) => option.getAttribute('aria-selected') === 'true') ?? null;
  }

  function move(step: 1 | -1): void {
    const list = options();
    if (list.length === 0) return;
    const index = active ? list.indexOf(active) : -1;
    const next =
      index === -1
        ? (selectedOption() ?? (step === 1 ? list[0] : list[list.length - 1]))
        : list[Math.min(Math.max(index + step, 0), list.length - 1)];
    setActive(next);
  }

  function commit(option: HTMLElement): void {
    const zone = option.dataset.value ?? '';
    if (!isKnownZone(zone)) return;
    selectTimeZoneOption(select!, zone);
    close();
  }

  function syncFromSelect(): void {
    // A zone added to the select (onboarding's auto-detect) must also be in the list
    if (!choices.some((choice) => choice.value === select!.value)) choicesBuiltAt = -Infinity;
    if (!isOpen) input!.value = committedLabel();
  }

  input.value = committedLabel();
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
      const count = open(input.value);
      // Ranked first, so Enter picks the closest match
      setActive(input.value.trim() === '' ? null : (options()[0] ?? null));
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
          if (!wasOpen) open();
          if (!event.altKey || wasOpen) move(event.key === 'ArrowDown' ? 1 : -1);
          break;
        }
        case 'Home':
        case 'End': {
          if (!isOpen) return;
          event.preventDefault();
          const list = options();
          setActive((event.key === 'Home' ? list[0] : list[list.length - 1]) ?? null);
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
        setActive(selectedOption());
      }
      input.focus({ preventScroll: true });
    },
    { signal }
  );

  // A press inside the list must not count as leaving the field, until the press ends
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
      const option = (event.target as Element).closest<HTMLElement>('[role="option"]');
      if (option) commit(option);
    },
    { signal }
  );

  // A touch scroll ends in pointercancel with no click; close if focus left while the finger was down
  const endPress = () => {
    if (!pointerInPopup) return;
    pointerInPopup = false;
    setTimeout(() => {
      if (!root.contains(doc.activeElement)) close();
    }, 0);
  };
  doc.addEventListener('pointerup', endPress, { signal });
  doc.addEventListener('pointercancel', endPress, { signal });

  root.addEventListener(
    'focusout',
    (event) => {
      if (pointerInPopup) return;
      const next = event.relatedTarget as Node | null;
      if (next && root.contains(next)) return;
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

  // Focus stays in the input, so popover light dismiss can't be used; see design-system/03-forms.md
  doc.addEventListener(
    'pointerdown',
    (event) => {
      if (root.contains(event.target as Node | null)) return;
      close();
    },
    { signal }
  );
}
