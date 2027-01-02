import { navigate } from 'astro:transitions/client';

/** Member spending rows carry data-href; links and buttons inside a row keep their own click. */
export function openMemberReport(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  if (target.closest('a, button')) return;
  const href = target.closest<HTMLElement>('tr[data-href]')?.dataset.href;
  if (href) navigate(href);
}
