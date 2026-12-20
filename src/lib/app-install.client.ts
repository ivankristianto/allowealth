import { onPageReady } from '@/lib/page-lifecycle.client';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function initAppInstall() {
  const standalone = window.matchMedia('(display-mode: standalone)');
  const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
  let installPrompt: InstallPromptEvent | null = null;

  function updateHelp() {
    const help = document.querySelector<HTMLElement>('[data-install-help]');
    const native = help?.querySelector<HTMLElement>('[data-native-install]');
    if (!help || !native) return;

    help.hidden = standalone.matches || navigatorWithStandalone.standalone === true;
    if (!installPrompt && native.contains(document.activeElement)) {
      help.querySelector('summary')?.focus();
    }
    native.hidden = !installPrompt;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    updateHelp();
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    updateHelp();
  });

  standalone.addEventListener('change', updateHelp);
  onPageReady((signal) => {
    updateHelp();

    const help = document.querySelector('[data-install-help]');
    const button = help?.querySelector<HTMLButtonElement>('[data-native-install] button');
    const instructions = help?.querySelector<HTMLDetailsElement>('details');
    button?.addEventListener(
      'click',
      async () => {
        if (!installPrompt) return;
        const promptEvent = installPrompt;
        installPrompt = null;
        try {
          await promptEvent.prompt();
        } catch {
          if (instructions) instructions.open = true;
        } finally {
          updateHelp();
        }
      },
      { signal }
    );
  });
}
