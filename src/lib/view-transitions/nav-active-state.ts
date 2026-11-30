import { isNavPathActive } from '@/components/layouts/mobile-nav';
import { isSettingsSectionPath } from '@/lib/settings/sections';

const ACTIVE_CLASSES = [
  'bg-accent/10',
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

const isActivePath = isNavPathActive;

/** Inside a settings section the sidebar shows the settings list; everywhere else the app list. */
function updateNavListMode(currentPath: string): void {
  const settingsList = document.querySelector<HTMLElement>('[data-nav-list="settings"]');
  const appList = document.querySelector<HTMLElement>('[data-nav-list="app"]');
  if (!settingsList || !appList) return;
  const settingsMode = isSettingsSectionPath(currentPath);
  settingsList.hidden = !settingsMode;
  appList.hidden = settingsMode;
}

function updateNavActiveState(): void {
  const currentPath = window.location.pathname;
  updateNavListMode(currentPath);

  document.querySelectorAll<HTMLAnchorElement>('[data-nav-href]').forEach((link) => {
    const href = link.getAttribute('data-nav-href');
    if (!href) return;

    const active = isActivePath(href, currentPath);

    ACTIVE_CLASSES.forEach((className) => link.classList.toggle(className, active));
    INACTIVE_CLASSES.forEach((className) => link.classList.toggle(className, !active));

    if (active) {
      link.setAttribute('aria-current', 'page');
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

  document.querySelectorAll<HTMLAnchorElement>('[data-mobile-nav-href]').forEach((link) => {
    const href = link.getAttribute('data-mobile-nav-href');
    if (!href) return;

    const active = isActivePath(href, currentPath);
    link.classList.toggle('text-accent', active);

    if (active) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }

    const iconBg = link.querySelector<HTMLElement>('span.rounded-full');
    if (iconBg) {
      iconBg.classList.toggle('bg-accent/20', active);
      iconBg.classList.toggle('bg-surface-raised', !active);
    }

    const icon = link.querySelector('svg');
    if (icon) {
      icon.classList.toggle('scale-110', active);
    }
  });
}

document.addEventListener('astro:after-swap', updateNavActiveState);
