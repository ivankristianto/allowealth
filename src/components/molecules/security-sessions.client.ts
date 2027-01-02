import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';

export async function refreshSessionList(card: HTMLElement): Promise<boolean> {
  const list = card.querySelector<HTMLElement>('[data-sessions-list]');
  const loadError = card.querySelector<HTMLElement>('[data-sessions-error]');
  const revokeAll = card.querySelector<HTMLElement>('[data-revoke-all-action]');
  if (!list || !loadError || !revokeAll) return false;

  let loaded = false;
  try {
    replaceWithSanitizedHtml(list, await fetchPartial('/api/user/sessions'));
    loaded = true;
  } catch (err) {
    console.warn('[sessions] Failed to refresh session list', err);
  }
  list.hidden = !loaded;
  loadError.hidden = loaded;
  revokeAll.hidden = !loaded || !list.querySelector('[data-revoke-session]');
  return loaded;
}
