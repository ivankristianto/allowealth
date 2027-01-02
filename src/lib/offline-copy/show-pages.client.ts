import { navigate, type TransitionBeforePreparationEvent } from 'astro:transitions/client';
import { APP_LOCK_IDLE_MS } from '@/lib/app-lock/protocol';
import { applyThemeToDom, THEME_CHANGE_EVENT, type Theme } from '@/lib/utils/theme-client';
import { closeRow, LIVE_EVENTS, stepTarget } from './live-page-names';
import {
  addressForPeriod,
  type EntryType,
  entryTypeOf,
  HOME,
  pageKey,
  type SavedPages,
  transactionsAddress,
} from './pages';
import { formatSavedTime } from './saved-time';
import { onOfflineCopyChange, type StoredOfflineCopy } from './store.client';
import { refuseRequests } from './write-lock.client';

const REFUSED =
  'This doesn’t work in the offline copy. You can look, but not add or change anything.';
const NOT_SAVED = 'This page is not in the offline copy. Connect to the internet to see it.';
const ANSWER_MS = 6000;
const SPEAK_AFTER_MS = 100;
const LIVE_CHECK_MS = 5000;

const CONTROLS =
  'a[href], button, summary, input, select, textarea, label, [role="button"], [contenteditable]';
const STEP_CONTROLS =
  '[data-period-nav], [data-period-option], [data-filter-type], [data-currency-value], [data-pagination-step]';
const FIELDS = 'input, select, textarea, [contenteditable]';
const FIELD_KEYS = new Set(['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta']);
const READING_CONTROLS = [
  STEP_CONTROLS,
  'summary',
  '[data-period-trigger]',
  '[data-row-open]',
  '[data-row-panel-close]',
  '[data-account-open]',
  '[data-account-panel-close]',
  '[popovertarget^="summary-info-"]',
  '[data-budget-open-shares]',
  '[data-budget-close-shares]',
  '[data-budget-review-filter]',
  '[data-budget-clear-review]',
  '[data-theme-option]',
  '[data-profile-button]',
  '[data-more-open]',
  '[data-sidebar-toggle]',
  '[data-saved-copy-bar] button',
  'form[method="dialog"] button',
].join(', ');

const isPress = ({ key }: KeyboardEvent) => key === 'Enter' || key === ' ';

function applyStyle(element: HTMLElement, style: string) {
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    element.style.setProperty(
      declaration.slice(0, colon).trim(),
      declaration.slice(colon + 1).trim()
    );
  }
}

function preloadStyle(href: string): Promise<unknown> {
  return new Promise((resolve) => {
    const preload = document.createElement('link');
    Object.assign(preload, { rel: 'preload', as: 'style', href });
    preload.onload = preload.onerror = resolve;
    document.head.append(preload);
  });
}

const idleSince = () => ({ clock: Date.now(), uptime: performance.now() });

export function showSavedPages(copy: StoredOfflineCopy, saved: SavedPages): void {
  const liveFetch = window.fetch.bind(window);
  let { pages } = saved;
  let currency = saved.currency;
  let theme: Theme | undefined;
  let activeAt = idleSince();
  let locked = false;
  let answerTimer: ReturnType<typeof setTimeout> | undefined;
  let focusAfterSwap = '';

  function addressOf({ origin, pathname, search }: URL): string | undefined {
    if (origin !== location.origin) return undefined;
    const path = pathname === '/' ? HOME : pathname;
    const address = saved.entries[pageKey(currency, path + search)] ?? path + search;
    return pageKey(currency, address) in pages ? address : undefined;
  }

  const go = (address: string, history: 'push' | 'replace' = 'replace') =>
    void navigate(address, { history });

  function answer(message: string) {
    const box = document.querySelector<HTMLElement>('[data-offline-answer]');
    const spoken = document.querySelector<HTMLElement>('[data-offline-answer-spoken]');
    if (!box || !spoken) return;
    const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog:modal');
    const host = dialogs[dialogs.length - 1] ?? document.body;
    if (box.parentElement !== host) host.append(spoken, box);
    else if (box.matches(':popover-open')) box.hidePopover();
    box.textContent = message;
    box.showPopover();
    spoken.textContent = '';
    clearTimeout(answerTimer);
    setTimeout(() => (spoken.textContent = message), SPEAK_AFTER_MS);
    answerTimer = setTimeout(() => box.hidePopover(), ANSWER_MS);
  }

  function refuse(event: Event, message = REFUSED) {
    event.preventDefault();
    event.stopImmediatePropagation();
    answer(message);
  }

  const linkOf = (control: Element) => control.closest<HTMLAnchorElement>('a[href]');

  function works(control: Element): boolean {
    if (control.matches(READING_CONTROLS)) return true;
    const link = linkOf(control);
    const anchor = link?.getAttribute('href') ?? '';
    if (anchor.startsWith('#')) return document.getElementById(anchor.slice(1)) !== null;
    return link !== null && addressOf(new URL(link.href)) !== undefined;
  }

  function lock() {
    if (locked) return;
    locked = true;
    pages = {};
    document.title = 'Allowealth';
    document.body.replaceChildren();
    location.reload();
  }

  function lockWhenDue(): boolean {
    const idle = Math.max(Date.now() - activeAt.clock, performance.now() - activeAt.uptime);
    const due = idle >= APP_LOCK_IDLE_MS || Date.now() >= copy.expiresAt;
    if (due) lock();
    return due;
  }

  async function savedPageLoader(event: TransitionBeforePreparationEvent) {
    const address = addressOf(event.to);
    if (address === undefined) {
      answer(NOT_SAVED);
      throw new DOMException(NOT_SAVED, 'NotFoundError');
    }
    event.to = new URL(address, location.origin);
    const page = new DOMParser().parseFromString(
      pages[pageKey(currency, address)] ?? '',
      'text/html'
    );
    const styles = page.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href^="/"]');
    await Promise.all([...styles].map(({ href }) => preloadStyle(href)));
    event.newDocument = page;
  }

  function markControl(control: HTMLElement) {
    if (!control.matches(CONTROLS)) return;
    const off = !works(control);
    if (off) control.setAttribute('aria-disabled', 'true');
    else if (control.hasAttribute('data-offline-off')) control.removeAttribute('aria-disabled');
    control.toggleAttribute('data-offline-off', off);
    if (off && 'readOnly' in control) control.readOnly = true;
  }

  function prepare(root: Element) {
    for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!(element instanceof HTMLElement)) continue;
      const style = element.getAttribute('style');
      if (style && !element.style.length) applyStyle(element, style);
      markControl(element);
    }
  }

  function fillBar(reachable: boolean) {
    const time = document.querySelector('[data-saved-copy-time]');
    if (time) time.textContent = formatSavedTime(copy.savedAt);
    const live = document.querySelector<HTMLElement>('[data-open-live]');
    if (live) live.hidden = !reachable;
  }

  async function checkLiveApp() {
    if (document.hidden) return;
    const reachable =
      navigator.onLine &&
      (await liveFetch('/api/ready', {
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(LIVE_CHECK_MS),
      }).then(
        (response) => response.ok,
        () => false
      ));
    fillBar(reachable);
  }

  function rememberFocus(control: Element) {
    const attribute = ['period-nav', 'filter-type', 'currency-value', 'pagination-step']
      .map((name) => `data-${name}`)
      .find((name) => control.hasAttribute(name));
    focusAfterSwap = attribute
      ? `[${attribute}="${control.getAttribute(attribute)}"]`
      : '[data-period-trigger]';
  }

  function restoreFocus() {
    if (!focusAfterSwap) return;
    const candidates = document.querySelectorAll<HTMLElement>(
      `${focusAfterSwap}:not(:disabled), [data-period-trigger]`
    );
    focusAfterSwap = '';
    [...candidates]
      .sort(
        (a, b) =>
          Number(a.matches('[data-period-trigger]')) - Number(b.matches('[data-period-trigger]'))
      )
      .find((control) => control.checkVisibility())
      ?.focus({ preventScroll: true });
  }

  function openStep(event: Event, control: HTMLElement): boolean {
    const here = new URL(location.href);
    const { filterType, paginationStep, themeOption } = control.dataset;
    if (themeOption) {
      theme = themeOption as Theme;
      applyThemeToDom(theme);
      document.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme } }));
    } else if (filterType) {
      go(transactionsAddress(filterType as EntryType, here.searchParams.get('month') ?? ''));
    } else if (paginationStep) {
      const list = control.closest<HTMLElement>('[data-pagination]')?.dataset;
      const page = stepTarget(paginationStep, Number(list?.currentPage), Number(list?.totalPages));
      const month = here.searchParams.get('month') ?? '';
      if (page) go(transactionsAddress(entryTypeOf(here), month, page), 'push');
    } else {
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }

  function onClick(event: MouseEvent) {
    const control =
      event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROLS) : null;
    if (!control) return;
    if (control.matches('[data-open-live]')) return lock();
    if (!works(control)) return refuse(event, linkOf(control) ? NOT_SAVED : REFUSED);
    if (control.matches(STEP_CONTROLS)) rememberFocus(control);
    openStep(event, control);
  }

  function onKey(event: KeyboardEvent) {
    const control =
      event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROLS) : null;
    if (!control || works(control)) return;
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey || /^F\d/.test(event.key);
    const refused = control.matches(FIELDS)
      ? !isShortcut && !FIELD_KEYS.has(event.key)
      : isPress(event);
    if (refused) refuse(event, linkOf(control) ? NOT_SAVED : REFUSED);
  }

  function onFieldEvent(event: Event) {
    const field = event.target;
    if (!(field instanceof Element) || !field.matches(FIELDS) || works(field)) return;
    refuse(event);
    if (!(field instanceof HTMLSelectElement)) return;
    const original = [...field.options].findIndex((option) => option.defaultSelected);
    field.selectedIndex = Math.max(original, 0);
  }

  function onGesture(event: Event) {
    refuse(event);
    const { id } = (event as CustomEvent<{ id?: string }>).detail;
    const row = id && `[data-transaction-id="${CSS.escape(id)}"] [data-swipe-row]`;
    if (row) document.querySelectorAll<HTMLElement>(row).forEach(closeRow);
  }

  refuseRequests(REFUSED, () => answer(REFUSED));

  document.addEventListener('astro:before-preparation', (event) => {
    event.loader = () => savedPageLoader(event);
  });
  document.addEventListener('astro:after-swap', () => {
    if (theme) applyThemeToDom(theme);
    prepare(document.body);
    fillBar(false);
    void checkLiveApp();
  });
  document.addEventListener('astro:page-load', restoreFocus);
  new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      if (type === 'attributes') markControl(target as HTMLElement);
      for (const node of addedNodes) if (node instanceof Element) prepare(node);
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributeFilter: ['href'],
  });

  const capture = { capture: true };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'click']) {
    window.addEventListener(
      type,
      (event) => {
        if (!event.isTrusted) return;
        if (lockWhenDue()) event.stopImmediatePropagation();
        else activeAt = idleSince();
      },
      capture
    );
  }
  window.addEventListener('click', onClick, capture);
  window.addEventListener('keydown', onKey, capture);
  window.addEventListener(
    'mousedown',
    (event) => {
      if (event.target instanceof HTMLSelectElement) onFieldEvent(event);
    },
    capture
  );
  for (const type of ['input', 'change']) window.addEventListener(type, onFieldEvent, capture);
  window.addEventListener('beforeinput', (event) => refuse(event), capture);
  window.addEventListener(
    'submit',
    (event) => {
      if ((event.target as HTMLFormElement).method !== 'dialog') refuse(event);
    },
    capture
  );
  for (const type of [LIVE_EVENTS.swipeDelete, LIVE_EVENTS.longPress]) {
    window.addEventListener(type, onGesture, capture);
  }
  window.addEventListener(
    LIVE_EVENTS.periodChange,
    (event) => {
      event.stopImmediatePropagation();
      const { period } = (event as CustomEvent<{ period: string }>).detail;
      go(addressForPeriod(new URL(location.href), period, saved.month));
    },
    capture
  );
  window.addEventListener('currency:request', (event) => {
    event.preventDefault();
    currency = (event as CustomEvent<{ currency: string }>).detail.currency;
    const here = new URL(location.href);
    go(addressOf(here) ?? here.pathname);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) lock();
    else if (locked) location.reload();
  });
  window.addEventListener('pagehide', () => {
    locked = true;
    pages = {};
    document.body.replaceChildren();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });
  window.addEventListener('online', () => void checkLiveApp());
  window.addEventListener('offline', () => void checkLiveApp());
  onOfflineCopyChange(lock);
  setInterval(() => {
    if (!lockWhenDue()) void checkLiveApp();
  }, LIVE_CHECK_MS);

  go(addressOf(new URL(location.href)) ?? HOME);
}
