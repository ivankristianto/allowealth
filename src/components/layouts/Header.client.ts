import { SETTINGS_INDEX_PATH } from '@/lib/settings/sections';
import { isNavPathActive } from './nav-path';
import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { FILTERS_RESET_EVENT, PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { onPageReady } from '@/lib/page-lifecycle.client';

function dispatchDrawerOpenEvent(): void {
  document.dispatchEvent(new CustomEvent('open-transaction-drawer'));
}

function handleHeaderClick(event: Event): void {
  const target = event.target as HTMLElement | null;
  const trigger =
    target?.closest('[data-open-transaction-drawer]') ?? target?.closest('#bulk-entry-button');
  if (!trigger) return;

  dispatchDrawerOpenEvent();
}

function setHeaderSubtitle(label: string): void {
  const subtitle = document.querySelector('[data-header-subtitle]');
  if (subtitle) subtitle.textContent = label;
}

function resolvePeriodLabel(period: string): string | null {
  const periodOption = document.querySelector<HTMLElement>(`[data-period-option="${period}"]`);
  if (!periodOption) return null;
  return periodOption.dataset.periodLabel || periodOption.textContent?.trim() || null;
}

const settingsRailLink = `[data-nav-href="${SETTINGS_INDEX_PATH}"]`;

const settingsFocusTargets = {
  heading: '[data-settings-heading]',
  more: '[data-more-open]',
  rail: settingsRailLink,
  profile: '[data-profile-button]',
} as const;
const settingsEntrances = {
  '[data-more-sheet]': 'more',
  [settingsRailLink]: 'rail',
  '[data-profile-menu]': 'profile',
} as const;

function prepareSettingsFocus(event: TransitionBeforeSwapEvent): void {
  const { from, to, sourceElement, newDocument } = event;
  const settingsDestination = isNavPathActive(SETTINGS_INDEX_PATH, to.pathname);
  const entrance =
    settingsDestination && sourceElement
      ? Object.entries(settingsEntrances).find(([selector]) => sourceElement.closest(selector))?.[1]
      : undefined;
  if (
    settingsDestination &&
    !to.hash &&
    (entrance ||
      event.navigationType === 'traverse' ||
      from.pathname !== to.pathname ||
      from.search !== to.search)
  ) {
    newDocument.documentElement.dataset.settingsFocus = 'heading';
  }

  if (event.navigationType === 'traverse') {
    const returnFocus = history.state?.settingsReturnFocus;
    if (
      event.direction === 'back' &&
      !settingsDestination &&
      isNavPathActive(SETTINGS_INDEX_PATH, from.pathname) &&
      (returnFocus === 'more' || returnFocus === 'rail' || returnFocus === 'profile')
    ) {
      newDocument.documentElement.dataset.settingsFocus = returnFocus;
    }
    return;
  }

  if (entrance || history.state?.settingsReturnFocus) {
    history.replaceState({ ...history.state, settingsReturnFocus: entrance }, '');
  }
}

function initHeaderListeners(signal: AbortSignal): void {
  const root = document.documentElement;
  const focus = root.dataset.settingsFocus as keyof typeof settingsFocusTargets | undefined;
  if (focus && Object.hasOwn(settingsFocusTargets, focus)) {
    delete root.dataset.settingsFocus;
    const selectors = [settingsFocusTargets[focus]];
    if (focus !== 'heading') selectors.push(settingsFocusTargets.more, settingsFocusTargets.rail);
    selectors
      .map((selector) => document.querySelector<HTMLElement>(selector))
      .find((element) => element?.getClientRects().length)
      ?.focus({ preventScroll: true });
  }
  document.addEventListener('astro:before-swap', prepareSettingsFocus, { signal });

  document.addEventListener('click', handleHeaderClick, { signal });

  // Update subtitle when period changes (e.g., month navigation)
  window.addEventListener(
    PERIOD_CHANGE_EVENT,
    (e: Event) => {
      const { label } = (e as CustomEvent).detail;
      if (!label) return;
      setHeaderSubtitle(label);
    },
    { signal }
  );

  // Reset filters emits month key only; resolve to human-readable label for subtitle.
  window.addEventListener(
    FILTERS_RESET_EVENT,
    (e: Event) => {
      const { month } = (e as CustomEvent).detail || {};
      if (!month) return;
      const label = resolvePeriodLabel(month);
      if (label) setHeaderSubtitle(label);
    },
    { signal }
  );
}

/**
 * Publishes the header's real height as --app-header-measured-h, so an element pinned under
 * it clears a header that wraps taller (a long title, the App Lock button, larger text).
 */
function trackHeaderHeight(signal: AbortSignal): void {
  const header = document.querySelector<HTMLElement>('[data-app-header]');
  if (!header) return;
  const publish = () =>
    document.documentElement.style.setProperty(
      '--app-header-measured-h',
      `${header.offsetHeight}px`
    );
  publish();
  const observer = new ResizeObserver(publish);
  observer.observe(header);
  signal.addEventListener('abort', () => observer.disconnect());
}

onPageReady(initHeaderListeners);
onPageReady(trackHeaderHeight);
