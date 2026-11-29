/**
 * Reports Renderer
 *
 * Client-side module for rendering HTML fragments into the reports page.
 * Handles HTML injection and animations for smooth transitions.
 *
 * Following the pattern from docs/architecture/002-interactive-pages.md
 */

import { animate } from 'motion/mini';
import { dispatchReinitEvent } from '@/lib/utils/dom';
import { initPeriodNavigator } from '@/components/molecules/PeriodNavigator.client';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

/**
 * Parse HTML partials from API response
 * Extracts partials marked with <!-- PARTIAL:name --> comments
 */
export function parseHtmlPartials(html: string): {
  summary?: string;
  charts?: string;
  table?: string;
  members?: string;
  selector?: string;
  previews?: string;
  wealth?: string;
  sources?: string;
  history?: string;
} {
  const partials: {
    summary?: string;
    charts?: string;
    table?: string;
    members?: string;
    selector?: string;
    previews?: string;
    wealth?: string;
    sources?: string;
    history?: string;
  } = {};

  // Extract summary partial
  const summaryMatch = html.match(/<!-- PARTIAL:summary -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (summaryMatch) partials.summary = summaryMatch[1].trim();

  // Extract charts partial
  const chartsMatch = html.match(/<!-- PARTIAL:charts -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (chartsMatch) partials.charts = chartsMatch[1].trim();

  // Extract table partial
  const tableMatch = html.match(/<!-- PARTIAL:table -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (tableMatch) partials.table = tableMatch[1].trim();

  // Extract members partial
  const membersMatch = html.match(/<!-- PARTIAL:members -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (membersMatch) partials.members = membersMatch[1].trim();

  // Extract selector partial
  const selectorMatch = html.match(/<!-- PARTIAL:selector -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (selectorMatch) partials.selector = selectorMatch[1].trim();

  // Extract previews partial
  const previewsMatch = html.match(/<!-- PARTIAL:previews -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (previewsMatch) partials.previews = previewsMatch[1].trim();

  // Extract wealth partial
  const wealthMatch = html.match(/<!-- PARTIAL:wealth -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (wealthMatch) partials.wealth = wealthMatch[1].trim();

  // Extract sources partial
  const sourcesMatch = html.match(/<!-- PARTIAL:sources -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (sourcesMatch) partials.sources = sourcesMatch[1].trim();

  // Extract history partial
  const historyMatch = html.match(/<!-- PARTIAL:history -->\n([\s\S]*?)(?=<!-- PARTIAL:|$)/);
  if (historyMatch) partials.history = historyMatch[1].trim();

  return partials;
}

/**
 * Clear loading state inline styles after animation completes
 */
function clearLoadingStyles(container: HTMLElement): void {
  container.style.opacity = '';
  container.style.pointerEvents = '';
  container.removeAttribute('aria-busy');
}

/**
 * Render summary cards with fade-in animation
 */
export function renderSummaryHtml(html: string): void {
  const container = document.querySelector('[data-summary-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));

    // Animate individual cards with stagger
    const cards = container.querySelectorAll('[data-stat-card]');
    cards.forEach((card, i) => {
      // Motion library animation with keyframes
      animate(
        card,
        { opacity: [0, 1], y: [20, 0] } as any,
        { delay: i * 0.1, duration: 0.4, easing: [0.22, 1, 0.36, 1] } as any
      );
    });

    // Re-initialize BudgetSummary interactivity after HTML injection
    dispatchReinitEvent('budget-summary:reinit');
  });
}

/**
 * Render charts with fade-in animation
 */
export function renderChartsHtml(html: string): void {
  const container = document.querySelector('[data-charts-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));

    // Re-initialize charts after HTML injection
    // Small delay to ensure DOM is fully updated
    requestAnimationFrame(() => {
      document.dispatchEvent(new CustomEvent('charts:reinit'));
    });
  });
}

/**
 * Render category table with fade-in animation
 */
export function renderTableHtml(html: string): void {
  const container = document.querySelector('[data-table-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Render member spending table with fade-in animation
 */
export function renderMembersHtml(html: string): void {
  const container = document.querySelector('[data-member-table-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Render report selector with fade-in animation
 */
export function renderSelectorHtml(html: string): void {
  // The header slot renders twice (desktop header, top of <main> below lg); replace both
  const containers = Array.from(
    document.querySelectorAll<HTMLElement>('[data-selector-container]')
  );
  if (containers.length === 0) return;

  const injected = containers.map((container) =>
    animate(container, { opacity: [1, 0] }, {
      duration: 0.2,
      easing: 'ease-out',
    } as any).finished.then(() => {
      replaceWithSanitizedHtml(container, html);

      const fadeIn = animate(container, { opacity: [0, 1] }, {
        duration: 0.3,
        easing: 'ease-in',
      } as any);
      fadeIn.finished.then(() => clearLoadingStyles(container));
    })
  );

  // Re-initialize navigators and the ReportSelector script once every copy is in
  Promise.all(injected).then(() => {
    requestAnimationFrame(() => {
      if (document.querySelector('[data-selector-container] [data-period-navigator]')) {
        initPeriodNavigator();
      }
      document.dispatchEvent(new CustomEvent('astro:page-load'));
    });
  });
}

/**
 * Render previews section with fade-in animation
 */
export function renderPreviewsHtml(html: string): void {
  const container = document.querySelector('[data-previews-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Render wealth section with fade-in animation
 */
export function renderWealthHtml(html: string): void {
  const container = document.querySelector('[data-wealth-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML (server-rendered trusted content from our API)
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Render income sources table with fade-in animation
 */
export function renderSourcesHtml(html: string): void {
  const container = document.querySelector('[data-sources-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Render income history table with fade-in animation
 */
export function renderHistoryHtml(html: string): void {
  const container = document.querySelector('[data-history-container]') as HTMLElement;
  if (!container) return;

  // Fade out existing content
  animate(container, { opacity: [1, 0] }, {
    duration: 0.2,
    easing: 'ease-out',
  } as any).finished.then(() => {
    // Inject new HTML
    replaceWithSanitizedHtml(container, html);

    // Fade in new content and clear loading state after animation
    const fadeIn = animate(container, { opacity: [0, 1] }, {
      duration: 0.3,
      easing: 'ease-in',
    } as any);
    fadeIn.finished.then(() => clearLoadingStyles(container));
  });
}

/**
 * Show loading state for a container
 */
export function showLoadingState(containerSelector: string): void {
  const container = document.querySelector(containerSelector) as HTMLElement;
  if (!container) return;

  container.style.opacity = '0.5';
  container.style.pointerEvents = 'none';
  container.setAttribute('aria-busy', 'true');
}

/**
 * Hide loading state for a container
 */
export function hideLoadingState(containerSelector: string): void {
  const container = document.querySelector(containerSelector) as HTMLElement;
  if (!container) return;

  container.style.opacity = '1';
  container.style.pointerEvents = '';
  container.removeAttribute('aria-busy');
}

/**
 * Announce to screen readers
 */
export function announceToScreenReader(message: string): void {
  const announcement = document.createElement('div');
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-live', 'polite');
  announcement.className = 'sr-only';
  announcement.textContent = message;
  document.body.appendChild(announcement);

  // Remove after announcement
  setTimeout(() => {
    document.body.removeChild(announcement);
  }, 1000);
}
