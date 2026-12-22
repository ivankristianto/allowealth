/**
 * Currency Switcher Client Script
 *
 * Handles currency switching via cookie persistence.
 * Uses document-level event delegation so it survives Astro page transitions.
 */

import { linksCarryCurrency } from '@/lib/ui/linked-currency';

const COOKIE_NAME = 'activeCurrency';
const COOKIE_MAX_AGE = 31536000;
const INIT_KEY = '__currencySwitcherInit';

interface SwitcherWindow extends Window {
  [INIT_KEY]?: boolean;
}

export function setActiveCurrencyCookie(currency: string): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE_NAME}=${currency}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

function handleCurrencySwitch(event: Event): void {
  const target = event.target as HTMLElement;
  const button = target.closest<HTMLElement>('[data-currency-switcher] [data-currency-value]');
  if (!button) return;

  const currency = button.dataset.currencyValue;
  if (!currency) return;

  // Don't reload if already active
  if (button.getAttribute('aria-checked') === 'true') return;

  const request = new CustomEvent('currency:request', { detail: { currency }, cancelable: true });
  if (!window.dispatchEvent(request)) return;

  setActiveCurrencyCookie(currency);

  // Remove ?currency= from URL if present, then reload
  const url = new URL(window.location.href);
  if (linksCarryCurrency(url.pathname)) url.searchParams.set('currency', currency);
  else url.searchParams.delete('currency');
  window.location.href = url.toString();
}

function handleCurrencyKeys(event: KeyboardEvent): void {
  const button = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-report-currency] [role="radio"]'
  );
  if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const next = button.parentElement?.querySelector<HTMLButtonElement>('[role="radio"]:not(:focus)');
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
}

function initCurrencySwitcher(): void {
  const w = window as SwitcherWindow;
  if (w[INIT_KEY]) return;

  // Delegate at document level so it survives DOM swaps during page transitions
  document.addEventListener('click', handleCurrencySwitch);
  document.addEventListener('keydown', handleCurrencyKeys);
  w[INIT_KEY] = true;
}

initCurrencySwitcher();
