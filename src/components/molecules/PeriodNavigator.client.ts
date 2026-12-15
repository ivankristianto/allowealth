/**
 * Period Navigator Client Script
 *
 * Handles period navigation interactions and dispatches events.
 * Separated from component for explicit initialization after HTML injection.
 */

import { PERIOD_CHANGE_EVENT, FILTERS_RESET_EVENT } from '@/lib/constants/events';

interface PeriodOption {
  value: string;
  label: string;
  shortLabel: string;
}

// Track initialized navigators to avoid duplicate handlers
let initializedNavigators = new WeakSet<Element>();
const navigatorControllers = new Set<AbortController>();

function cleanupPeriodNavigatorListeners(): void {
  navigatorControllers.forEach((controller) => {
    controller.abort();
  });
  navigatorControllers.clear();
  initializedNavigators = new WeakSet<Element>();
}

export function initPeriodNavigator() {
  document.querySelectorAll('[data-period-navigator]').forEach((navigator) => {
    // Skip if already initialized
    if (initializedNavigators.has(navigator)) return;
    initializedNavigators.add(navigator);

    const periodInput = navigator.querySelector('[data-period-input]') as HTMLInputElement;
    const currentLabelEl = navigator.querySelector('[data-period-current-label]');
    const shortLabelEl = navigator.querySelector('[data-period-short-label]');
    const prevBtn = navigator.querySelector('[data-period-nav="prev"]') as HTMLButtonElement;
    const nextBtn = navigator.querySelector('[data-period-nav="next"]') as HTMLButtonElement;
    const trigger = navigator.querySelector('[data-period-trigger]') as HTMLButtonElement | null;
    const optionsList = navigator.querySelector('[data-period-options-list]') as HTMLElement | null;

    if (!periodInput || !currentLabelEl || !shortLabelEl) return;
    // Typed bindings so hoisted helpers like setPeriod see non-null labels.
    const currentLabel: Element = currentLabelEl;
    const shortLabel: Element = shortLabelEl;

    const navigatorController = new AbortController();
    navigatorControllers.add(navigatorController);
    const { signal } = navigatorController;

    let touchStartY = 0;
    let suppressTouchClick = false;

    if (optionsList) {
      optionsList.addEventListener(
        'touchstart',
        (e: TouchEvent) => {
          touchStartY = e.touches[0]?.clientY ?? 0;
          suppressTouchClick = false;
        },
        { passive: true, signal }
      );

      optionsList.addEventListener(
        'touchmove',
        (e: TouchEvent) => {
          const currentY = e.touches[0]?.clientY ?? touchStartY;
          if (Math.abs(currentY - touchStartY) > 8) {
            suppressTouchClick = true;
          }
        },
        { passive: true, signal }
      );

      const clearTouchScrollGuard = () => {
        if (!suppressTouchClick) return;
        window.setTimeout(() => {
          suppressTouchClick = false;
        }, 80);
      };

      optionsList.addEventListener('touchend', clearTouchScrollGuard, { passive: true, signal });
      optionsList.addEventListener('touchcancel', clearTouchScrollGuard, { passive: true, signal });
    }

    // Get available periods from data attribute
    const optionsData = navigator.getAttribute('data-period-options');
    const availableOptions: PeriodOption[] = optionsData ? JSON.parse(optionsData) : [];
    const deferred = navigator.hasAttribute('data-defer-period');
    const newestFirst = navigator.getAttribute('data-newest-first') === 'true';

    const hasPrevAt = (index: number): boolean =>
      newestFirst ? index < availableOptions.length - 1 : index > 0;
    const hasNextAt = (index: number): boolean =>
      newestFirst ? index > 0 : index < availableOptions.length - 1;
    const prevIndexAt = (index: number): number => (newestFirst ? index + 1 : index - 1);
    const nextIndexAt = (index: number): number => (newestFirst ? index - 1 : index + 1);

    // Update dropdown active highlight to match current selection
    function updateDropdownHighlight() {
      const currentValue = periodInput.value;
      navigator.querySelectorAll('[data-period-option]').forEach((btn) => {
        const el = btn as HTMLElement;
        if (el.dataset.periodOption === currentValue) {
          el.classList.add('bg-primary/10', 'text-primary');
        } else {
          el.classList.remove('bg-primary/10', 'text-primary');
        }
      });
    }

    // Update navigation button states
    function updateNavButtons() {
      const currentPeriod = periodInput.value;
      const currentIndex = availableOptions.findIndex((option) => option.value === currentPeriod);

      if (prevBtn) {
        const hasPrev = hasPrevAt(currentIndex);
        prevBtn.disabled = !hasPrev;
        prevBtn.setAttribute('aria-disabled', hasPrev ? 'false' : 'true');
        prevBtn.setAttribute('data-has-prev', hasPrev ? 'true' : 'false');

        if (hasPrev) {
          prevBtn.classList.remove('opacity-30', 'cursor-not-allowed', 'pointer-events-none');
        } else {
          prevBtn.classList.add('opacity-30', 'cursor-not-allowed', 'pointer-events-none');
        }
      }

      if (nextBtn) {
        const hasNext = hasNextAt(currentIndex);
        nextBtn.disabled = !hasNext;
        nextBtn.setAttribute('aria-disabled', hasNext ? 'false' : 'true');
        nextBtn.setAttribute('data-has-next', hasNext ? 'true' : 'false');

        if (hasNext) {
          nextBtn.classList.remove('opacity-30', 'cursor-not-allowed', 'pointer-events-none');
        } else {
          nextBtn.classList.add('opacity-30', 'cursor-not-allowed', 'pointer-events-none');
        }
      }

      updateDropdownHighlight();
    }

    function showOption(option: PeriodOption) {
      periodInput.value = option.value;
      currentLabel.textContent = option.label;
      shortLabel.textContent = option.shortLabel;
      updateNavButtons();
    }

    // Set period programmatically (used by filtersReset)
    function setPeriod(value: string) {
      const option = availableOptions.find((o) => o.value === value);
      if (option) showOption(option);
    }

    // Handle period dropdown selection
    navigator.querySelectorAll('[data-period-option]').forEach((btn) => {
      btn.addEventListener(
        'click',
        (e: Event) => {
          if (suppressTouchClick) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }

          e.preventDefault();
          e.stopPropagation();

          const value = (btn as HTMLElement).dataset.periodOption || '';
          const chosen = availableOptions.find((option) => option.value === value);
          if (!chosen) return;

          if (!deferred) showOption(chosen);
          optionsList?.hidePopover();
          trigger?.focus();

          window.dispatchEvent(
            new CustomEvent(PERIOD_CHANGE_EVENT, {
              detail: { period: chosen.value, label: chosen.label, navigator },
            })
          );
        },
        { signal }
      );
    });

    // Handle navigation buttons
    if (prevBtn) {
      prevBtn.addEventListener(
        'click',
        (e: Event) => {
          e.preventDefault();
          if (prevBtn.disabled) return;

          const currentPeriod = periodInput.value;
          const currentIndex = availableOptions.findIndex(
            (option) => option.value === currentPeriod
          );
          const prevIndex = prevIndexAt(currentIndex);

          if (prevIndex >= 0 && prevIndex < availableOptions.length) {
            const prevOption = availableOptions[prevIndex];
            if (!deferred) showOption(prevOption);

            // Dispatch custom event
            window.dispatchEvent(
              new CustomEvent(PERIOD_CHANGE_EVENT, {
                detail: { period: prevOption.value, label: prevOption.label, navigator },
              })
            );
          }
        },
        { signal }
      );
    }

    if (nextBtn) {
      nextBtn.addEventListener(
        'click',
        (e: Event) => {
          e.preventDefault();
          if (nextBtn.disabled) return;

          const currentPeriod = periodInput.value;
          const currentIndex = availableOptions.findIndex(
            (option) => option.value === currentPeriod
          );
          const nextIndex = nextIndexAt(currentIndex);

          if (nextIndex >= 0 && nextIndex < availableOptions.length) {
            const nextOption = availableOptions[nextIndex];
            if (!deferred) showOption(nextOption);

            // Dispatch custom event
            window.dispatchEvent(
              new CustomEvent(PERIOD_CHANGE_EVENT, {
                detail: { period: nextOption.value, label: nextOption.label, navigator },
              })
            );
          }
        },
        { signal }
      );
    }

    // A page can render two navigators (header from lg, in-page below lg); keep them in step.
    window.addEventListener(
      PERIOD_CHANGE_EVENT,
      (e: Event) => {
        const { period, confirmed } = (e as CustomEvent).detail || {};
        if (deferred && !confirmed) return;
        if (period && period !== periodInput.value) setPeriod(period);
      },
      { signal }
    );

    // Listen for filters reset to restore current month
    window.addEventListener(
      FILTERS_RESET_EVENT,
      (e: Event) => {
        const { month } = (e as CustomEvent).detail || {};
        if (month) setPeriod(month);
      },
      { signal }
    );

    // Initialize button states
    updateNavButtons();
  });
}

// Auto-initialize on page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPeriodNavigator);
} else {
  initPeriodNavigator();
}

// Re-initialize on Astro page transitions
document.addEventListener('astro:page-load', initPeriodNavigator);
document.addEventListener('astro:before-swap', cleanupPeriodNavigatorListeners);
