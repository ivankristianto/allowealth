// Navigation client-side initialization
// Handles sidebar collapse

const STORAGE_KEY = 'ff.sidebar.collapsed';
const CONTROLLER_KEY = '__navigationController';

// Window interface augmentation for type safety
declare global {
  interface Window {
    [CONTROLLER_KEY]?: AbortController;
  }
}

function initNavigation() {
  // Cleanup previous listeners
  window[CONTROLLER_KEY]?.abort();

  const controller = new AbortController();
  window[CONTROLLER_KEY] = controller;
  const { signal } = controller;

  initSidebarCollapse(signal);
}

function initSidebarCollapse(signal: AbortSignal) {
  const root = document.querySelector('[data-sidebar-root]');
  if (!root) return;

  const toggles = document.querySelectorAll('[data-sidebar-toggle]');
  if (!toggles.length) return;

  let isCollapsed = root.getAttribute('data-sidebar-collapsed') === 'true';

  const applyCollapsedState = () => {
    root.setAttribute('data-sidebar-collapsed', isCollapsed ? 'true' : 'false');
    toggles.forEach((toggle) => {
      toggle.setAttribute('aria-label', isCollapsed ? 'Expand sidebar' : 'Collapse sidebar');
      toggle.setAttribute('title', isCollapsed ? 'Expand sidebar' : 'Collapse sidebar');
      toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    });
  };

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      isCollapsed = stored === 'true';
    }
  } catch {
    // localStorage unavailable
  }

  applyCollapsedState();

  toggles.forEach((toggle) => {
    if (!(toggle instanceof HTMLElement)) return;
    toggle.addEventListener(
      'click',
      () => {
        isCollapsed = !isCollapsed;
        applyCollapsedState();
        try {
          localStorage.setItem(STORAGE_KEY, String(isCollapsed));
        } catch {
          // localStorage unavailable
        }
      },
      { signal }
    );
  });
}

// Initialize on initial page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initNavigation, { once: true });
} else {
  initNavigation();
}

// Re-initialize after ViewTransitions navigation
document.addEventListener('astro:page-load', initNavigation);
