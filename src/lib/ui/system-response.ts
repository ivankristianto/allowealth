import { createLogger } from '@/lib/logger';
import tokens from '@/styles/tokens.css?raw';
import styles from './system-response.css?raw';

const log = createLogger('installer');
// These responses can render before Astro resolves its layouts or assets.
const standaloneStyles = tokens.replace('@theme static', ':root') + styles;

const pages = {
  500: {
    title: 'Setup could not finish',
    description: 'Ask your server administrator to check the setup logs, then try again.',
  },
  503: {
    title: 'Scheduled maintenance',
    description: 'The database is being upgraded. Try again in a minute.',
  },
} as const;

function systemResponse(status: keyof typeof pages): Response {
  const { title, description } = pages[status];
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (status === 503) headers.set('Retry-After', '60');

  return new Response(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} | allowealth</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <style>${standaloneStyles}</style>
    <script src="/scripts/theme-init.js"></script>
  </head>
  <body>
    <main>
      <div class="brand"><img src="/favicon.svg" alt="" width="28" height="28"> allowealth</div>
      <section aria-labelledby="status-title">
        <h1 id="status-title">${title}</h1>
        <p>${description}</p>
        <a href="">Try again</a>
      </section>
    </main>
  </body>
</html>`,
    { status, headers }
  );
}

export function maintenancePage(): Response {
  return systemResponse(503);
}

export function createMigrationFailedResponse(error: unknown): Response {
  log.error('Installer migration failed', error);
  return systemResponse(500);
}
