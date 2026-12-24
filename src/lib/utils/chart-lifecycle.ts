export interface ChartLifecycleOptions<TData = unknown> {
  containerSelector: string;
  parseData?: (raw: unknown) => TData | null;
  onInit: (container: HTMLElement, data: TData) => void;
  onThemeChange?: () => void;
  onCleanup?: () => void;
  rootMargin?: string;
}

export function isDarkTheme(): boolean {
  const explicitTheme = document.documentElement.getAttribute('data-theme');
  if (explicitTheme) {
    return explicitTheme === 'dark' || explicitTheme === 'night';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function createChartLifecycle<TData>({
  containerSelector,
  parseData,
  onInit,
  onThemeChange,
  onCleanup,
  rootMargin = '50px',
}: ChartLifecycleOptions<TData>): { init: () => void; cleanup: () => void } {
  let observer: IntersectionObserver | null = null;
  let startPending: (() => void) | null = null;
  let themeObserver: MutationObserver | null = null;
  let systemThemeMediaQuery: MediaQueryList | null = null;

  function cleanup(): void {
    if (observer) {
      observer.disconnect();
      observer = null;
    }

    if (startPending) {
      window.removeEventListener('beforeprint', startPending);
      startPending = null;
    }

    if (themeObserver) {
      themeObserver.disconnect();
      themeObserver = null;
    }

    if (systemThemeMediaQuery) {
      systemThemeMediaQuery.removeEventListener('change', handleSystemThemeChange);
      systemThemeMediaQuery = null;
    }

    onCleanup?.();
  }

  function handleSystemThemeChange(): void {
    const explicitTheme = document.documentElement.getAttribute('data-theme');
    if (!explicitTheme) {
      onThemeChange?.();
    }
  }

  function initThemeObserver(): void {
    if (!onThemeChange) return;

    if (themeObserver) {
      themeObserver.disconnect();
    }

    themeObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
          onThemeChange();
        }
      });
    });

    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    if (window.matchMedia) {
      systemThemeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      systemThemeMediaQuery.addEventListener('change', handleSystemThemeChange);
    }
  }

  function startChart(container: HTMLElement): void {
    const dataSource = container.closest<HTMLElement>('[data-chart-data]') ?? container;
    const dataAttr = dataSource.getAttribute('data-chart-data');
    if (!dataAttr) return;

    try {
      const rawData = JSON.parse(dataAttr);
      const parsed = parseData ? parseData(rawData) : (rawData as TData);
      if (!parsed) return;
      onInit(container, parsed);
    } catch (error) {
      console.warn('Failed to initialize chart:', error);
    }
  }

  function init(): void {
    cleanup();
    initThemeObserver();

    const pending = new Set(document.querySelectorAll<HTMLElement>(containerSelector));
    const start = (container: HTMLElement): void => {
      if (!pending.delete(container)) return;
      observer?.unobserve(container);
      startChart(container);
    };
    startPending = () => pending.forEach(start);
    window.addEventListener('beforeprint', startPending);

    if (!('IntersectionObserver' in window)) {
      startPending();
      return;
    }

    observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) start(entry.target as HTMLElement);
        });
      },
      { rootMargin }
    );

    pending.forEach((container) => observer?.observe(container));
  }

  return { init, cleanup };
}
