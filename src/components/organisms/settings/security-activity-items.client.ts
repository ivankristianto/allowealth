import { sanitizeHtmlFragment } from '@/lib/dom/sanitize-fragment';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

async function showMore(button: HTMLButtonElement, signal: AbortSignal): Promise<void> {
  button.disabled = true;
  try {
    const params = Object.fromEntries(new URLSearchParams(button.dataset.activityMore));
    const html = await fetchPartial('/api/security/activity', { params, signal });
    if (signal.aborted) return;
    const fragment = sanitizeHtmlFragment(html);
    const firstNew = fragment.querySelector<HTMLElement>('[data-activity-item]');
    button.closest('li')?.replaceWith(fragment);
    if (firstNew) {
      firstNew.tabIndex = -1;
      firstNew.focus({ preventScroll: true });
    }
  } catch {
    if (signal.aborted) return;
    button.disabled = false;
    addToast('Could not load more items. Try again.', 'error');
  }
}

onPageReady((signal) => {
  document.querySelector('#recent-activity')?.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-activity-more]');
    if (button) void showMore(button, signal);
  });
});
