import { navigate } from 'astro:transitions/client';

const scrollers = () => [
  document.documentElement,
  ...document.querySelectorAll<HTMLElement>('[data-scroll-container]'),
];

export async function reloadKeepingScroll(): Promise<void> {
  const path = location.pathname + location.search;
  const offsets = scrollers().map(({ scrollTop }) => scrollTop);
  document.addEventListener(
    'astro:page-load',
    () => {
      if (path !== location.pathname + location.search) return;
      scrollers().forEach((scroller, index) =>
        scroller.scrollTo({ top: offsets[index] ?? 0, behavior: 'instant' })
      );
    },
    { once: true }
  );
  await navigate(path, { history: 'replace' });
}
