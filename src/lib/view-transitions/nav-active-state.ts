import { SETTINGS_INDEX_PATH } from '@/lib/settings/sections';
import { isNavPathActive, navCurrentValue } from '@/components/layouts/nav-path';

const ACTIVE_CLASSES = [
  'bg-accent/5',
  'text-accent',
  'font-bold',
  'border-accent/20',
  'shadow-[0_2px_3px_-2px_var(--color-ink-muted)]',
];
const INACTIVE_CLASSES = [
  'text-ink/60',
  'hover:text-ink',
  'hover:bg-ink/10',
  'active:bg-ink-muted',
  'active:text-on-ink-muted',
  'font-medium',
  'border-transparent',
];

function updateNavActiveState(): void {
  const currentPath = window.location.pathname;
  const rail = document.querySelector('nav[aria-label="Main navigation"]');
  const inSettings = isNavPathActive(SETTINGS_INDEX_PATH, currentPath);
  const settingsTransition = inSettings || rail?.hasAttribute('data-settings-nav-context');
  rail?.toggleAttribute('data-settings-nav-context', inSettings);

  document.querySelectorAll<HTMLAnchorElement>('[data-nav-href]').forEach((link) => {
    const href = link.getAttribute('data-nav-href');
    if (!href) return;

    const current = navCurrentValue(href, currentPath, {
      exact: settingsTransition && link.hasAttribute('data-nav-exact'),
    });
    const active = current !== undefined;

    ACTIVE_CLASSES.forEach((className) => link.classList.toggle(className, active));
    INACTIVE_CLASSES.forEach((className) => link.classList.toggle(className, !active));

    if (current) {
      link.setAttribute('aria-current', current);
    } else {
      link.removeAttribute('aria-current');
    }

    const dot = link.querySelector<HTMLElement>('[data-nav-dot]');
    if (dot) {
      dot.classList.toggle('hidden', !active);
    }

    const icon = link.querySelector('svg');
    if (icon) {
      icon.classList.toggle('text-accent', active);
    }
  });
}

document.addEventListener('astro:after-swap', updateNavActiveState);
