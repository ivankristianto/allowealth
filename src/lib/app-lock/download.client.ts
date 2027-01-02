import { takeAppLockGrant } from '@/lib/app-lock/browser.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

onPageReady((signal) => {
  const download = document.querySelector<HTMLAnchorElement>('[data-app-lock-download]');
  if (!download || !takeAppLockGrant()) return;
  download.addEventListener(
    'click',
    async (event) => {
      event.preventDefault();
      try {
        const response = await fetch(download.href, { signal });
        if (!response.ok) throw new Error('Download failed');
        const file = await response.blob();
        signal.throwIfAborted();
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download =
          response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
          'export.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        if (!signal.aborted) addToast('Could not download the CSV.', 'error');
      }
    },
    { signal }
  );
});
