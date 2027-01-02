import { onPageReady } from '@/lib/page-lifecycle.client';
import { readOfflineCopy } from './store.client';

onPageReady(
  (signal) => {
    const links = document.querySelectorAll<HTMLElement>('[data-offline-copy-link]');

    async function update() {
      const available =
        !navigator.onLine && Boolean(await readOfflineCopy().catch(() => undefined));
      for (const link of links) link.hidden = !available;
    }

    window.addEventListener('online', update, { signal });
    window.addEventListener('offline', update, { signal });
    document.addEventListener('visibilitychange', update, { signal });
    void update();
  },
  { afterSwap: true }
);
