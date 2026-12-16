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

  document.querySelectorAll<HTMLAnchorElement>('[data-nav-href]').forEach((link) => {
    const href = link.getAttribute('data-nav-href');
    if (!href) return;

    const current = navCurrentValue(href, currentPath, {
      exact: link.hasAttribute('data-nav-exact'),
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

  document.querySelectorAll<HTMLAnchorElement>('[data-mobile-nav-href]').forEach((link) => {
    const href = link.getAttribute('data-mobile-nav-href');
    if (!href) return;

    const active = isNavPathActive(href, currentPath);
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
