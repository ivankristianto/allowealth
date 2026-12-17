const grants = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  if (!event.source?.id) return;
  if (event.data?.type === 'app-lock-grant' && typeof event.data.grant === 'string') {
    const previous = grants.get(event.source.id);
    if (previous?.token !== event.data.grant) {
      previous?.lifetime.abort();
      grants.set(event.source.id, { token: event.data.grant, lifetime: new AbortController() });
    }
  }
  if (event.data?.type === 'app-lock-revoke') {
    grants.get(event.source.id)?.lifetime.abort();
    grants.delete(event.source.id);
  }
  event.ports[0]?.postMessage(null);
});

self.addEventListener('fetch', (event) => {
  const { request, clientId } = event;
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Allowealth</title><main><h1>You’re offline</h1><p>Reconnect to open Allowealth.</p><a href="/app-lock">Retry</a></main></html>',
            {
              status: 503,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'Content-Security-Policy':
                  "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
              },
            }
          )
      )
    );
    return;
  }
  const grant = grants.get(clientId);
  if (
    !grant ||
    request.mode === 'navigate' ||
    request.mode === 'no-cors' ||
    request.destination ||
    new URL(request.url).origin !== self.location.origin ||
    new URL(request.url).pathname === '/api/app-lock'
  )
    return;

  event.respondWith(
    (async () => {
      const headers = new Headers(request.headers);
      headers.set('X-Allowealth-App-View', grant.token);
      // Never forward a view grant across a redirect.
      const signal = AbortSignal.any([request.signal, grant.lifetime.signal]);
      const response = await fetch(new Request(request, { headers, redirect: 'manual', signal }));
      if (response.status === 423 || response.status === 401) {
        (await self.clients.get(clientId))?.postMessage({ type: 'app-lock-required' });
      }
      if (grants.get(clientId) !== grant) return new Response(null, { status: 423 });
      return response;
    })()
  );
});
