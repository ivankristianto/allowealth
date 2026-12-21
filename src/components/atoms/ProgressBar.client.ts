function initProgressBar() {
  const progressBars = document.querySelectorAll<HTMLElement>('[data-target-width]');

  progressBars.forEach((bar) => {
    const shouldAnimate = bar.dataset.animate === 'true';
    const targetWidth = Number(bar.dataset.targetWidth);

    if (!shouldAnimate || bar.dataset.animated === 'true') {
      bar.style.width = `${targetWidth}%`;
      return;
    }

    // Use requestAnimationFrame to ensure the initial width (0%) is rendered
    // before transitioning to the target width
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        bar.style.width = `${targetWidth}%`;
      });
    });

    // Mark as animated to prevent re-animation
    bar.dataset.animated = 'true';
  });
}

// Guard against duplicate event listener registration in SPA sessions
const INITIALIZED_KEY = '__progressBarInitialized';
if (!(window as unknown as Record<string, boolean>)[INITIALIZED_KEY]) {
  (window as unknown as Record<string, boolean>)[INITIALIZED_KEY] = true;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProgressBar);
  } else {
    initProgressBar();
  }

  document.addEventListener('astro:after-swap', initProgressBar);

  document.addEventListener('budget-content-updated', initProgressBar);
}
