const grants = new Map();

const OFFLINE_BUILD = 'none';
const OFFLINE_FILE_LIST = '/offline-copy-files.json';
const OFFLINE_CACHE_PREFIX = 'offline-reader-';
const OFFLINE_CACHE = OFFLINE_CACHE_PREFIX + OFFLINE_BUILD;
const OFFLINE_PAGE = '/offline/';
const OFFLINE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
const COPY_DATABASE = 'allowealth-offline-copy';
const OFFLINE_VIEWS = 'offline-copy-views';
const OFFLINE_VIEW_PATH = '/offline-copy-view/';

const keptFiles = new Set();
const offlineViews = new Set();
const SAVE_WINDOW_MS = 120_000;
const STORAGE_TIMEOUT_MS = 3000;
const LIVE_WAIT_MS = 50;
let storageRead = false;
let cacheAnswers = true;
let preparedAt = -Infinity;

const pathsIn = async (cacheName) =>
  (await (await caches.open(cacheName)).keys()).map(({ url }) => new URL(url).pathname);

const offlineCaches = async () =>
  (await caches.keys()).filter((name) => name.startsWith(OFFLINE_CACHE_PREFIX));

async function readKeptFiles() {
  const paths = (await Promise.all((await offlineCaches()).map(pathsIn))).flat();
  keptFiles.clear();
  for (const path of paths) keptFiles.add(path);
}

async function readOfflineViews() {
  const paths = (await caches.has(OFFLINE_VIEWS)) ? await pathsIn(OFFLINE_VIEWS) : [];
  for (const path of paths) offlineViews.add(path.slice(OFFLINE_VIEW_PATH.length));
}

async function readStorage() {
  await Promise.all([readKeptFiles(), readOfflineViews()]);
  storageRead = true;
}

function within(limit, work) {
  return Promise.race([
    work,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Storage did not answer')), limit)
    ),
  ]);
}

const storageReading = readStorage();
const whenStorageRead = within(STORAGE_TIMEOUT_MS, storageReading).catch(() => {});
const liveWait = within(LIVE_WAIT_MS, storageReading).catch(() => {});

function savedCopy() {
  const reading = new Promise((resolve, reject) => {
    const opening = indexedDB.open(COPY_DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('copy');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const stored = opening.result.transaction('copy').objectStore('copy').get('current');
      stored.onsuccess = () => resolve(stored.result);
      stored.onerror = () => reject(stored.error);
      opening.result.close();
    };
  });
  return within(STORAGE_TIMEOUT_MS, reading);
}

async function cacheOfflineFiles(group) {
  const response = await fetch(OFFLINE_FILE_LIST, { cache: 'no-store', credentials: 'omit' });
  const list = await response.json();
  if (list.version !== OFFLINE_BUILD) throw new Error('The file list is from another build');
  const cache = await caches.open(OFFLINE_CACHE);
  const found = await Promise.all(list[group].map((file) => cache.match(file)));
  await cache.addAll(
    list[group]
      .filter((_, index) => !found[index])
      .map((file) => new Request(file, { cache: 'reload', credentials: 'omit', redirect: 'error' }))
  );
  await readKeptFiles();
}

async function dropUnusedFiles() {
  await whenStorageRead;
  if (keptFiles.size === 0 || Date.now() - preparedAt < SAVE_WINDOW_MS) return;
  const copy = await savedCopy();
  const names = await offlineCaches();
  if (
    copy &&
    !(names.includes(OFFLINE_CACHE) && (await pathsIn(OFFLINE_CACHE)).includes(OFFLINE_PAGE))
  )
    return;
  const used = copy ? [OFFLINE_CACHE, OFFLINE_CACHE_PREFIX + copy.build] : [];
  const unused = names.filter((name) => !used.includes(name));
  await Promise.all(unused.map((name) => caches.delete(name)));
  if (unused.length > 0) await readKeptFiles();
}

async function readerCache() {
  const copy = await savedCopy().catch(() => undefined);
  const kept = OFFLINE_CACHE_PREFIX + copy?.build;
  return caches.open((await caches.has(kept)) ? kept : OFFLINE_CACHE);
}

const found = (response) => (response?.ok ? response : Promise.reject(new Error('Not found')));

async function keptBuildFile(request, pathname) {
  const kept = caches.match(pathname).then(found);
  if (storageRead && cacheAnswers) {
    const file = await within(
      LIVE_WAIT_MS,
      kept.catch(() => undefined)
    ).catch(() => {
      cacheAnswers = false;
    });
    if (file) return file;
  }
  const live = fetch(request);
  return Promise.any([within(STORAGE_TIMEOUT_MS, kept), live.then(found)]).catch(() => live);
}

async function keptFile(request, pathname) {
  if (pathname.startsWith('/_astro/')) return keptBuildFile(request, pathname);
  try {
    return await fetch(request);
  } catch (error) {
    const cached = await (await readerCache()).match(pathname);
    if (cached) return cached;
    throw error;
  }
}

async function readerPage(status) {
  await whenStorageRead;
  if (!keptFiles.has(OFFLINE_PAGE)) return undefined;
  const cached = await (await readerCache()).match(OFFLINE_PAGE);
  return (
    cached &&
    new Response(cached.body, {
      status,
      headers: {
        ...OFFLINE_HEADERS,
        'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${self.location.origin}/api/ready; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      },
    })
  );
}

function plainOfflinePage() {
  return new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Allowealth</title><main><h1>You’re offline</h1><p>Reconnect to open Allowealth.</p><a href="/app-lock">Retry</a></main></html>',
    {
      status: 503,
      headers: {
        ...OFFLINE_HEADERS,
        'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      },
    }
  );
}

async function answerNavigation(request) {
  const { pathname } = new URL(request.url);
  if (pathname === '/offline' || pathname === OFFLINE_PAGE) {
    const reader = await readerPage(200).catch(() => undefined);
    if (reader) return reader;
  }
  try {
    return await fetch(request);
  } catch {
    return (await readerPage(503).catch(() => undefined)) ?? plainOfflinePage();
  }
}

async function noteOfflineView(id) {
  offlineViews.add(id);
  const cache = await caches.open(OFFLINE_VIEWS);
  await cache.put(OFFLINE_VIEW_PATH + id, new Response(''));
  const open = await self.clients.matchAll({ includeUncontrolled: true });
  const openIds = new Set(open.map((client) => client.id));
  for (const old of [...offlineViews]) {
    if (old === id || openIds.has(old)) continue;
    offlineViews.delete(old);
    await cache.delete(OFFLINE_VIEW_PATH + old);
  }
}

const isRead = ({ method }) => method === 'GET' || method === 'HEAD';

async function mayBelongToOfflineCopy(clientId) {
  const client = clientId ? await self.clients.get(clientId) : undefined;
  if (client?.frameType === 'top-level' && client.url.startsWith(self.location.origin)) {
    return false;
  }
  const open = await self.clients.matchAll({ includeUncontrolled: true });
  return open.some(({ id }) => offlineViews.has(id));
}

async function isRefusedOffline(request, clientId) {
  if (!offlineViews.has(clientId)) {
    return !isRead(request) && (await mayBelongToOfflineCopy(clientId));
  }
  const { origin, pathname } = new URL(request.url);
  const mayRead = mayBeKept(pathname) || pathname === '/api/ready';
  return !isRead(request) || origin !== self.location.origin || !mayRead;
}

const mayBeKept = (pathname) =>
  keptFiles.has(pathname) || (!storageRead && pathname.startsWith('/_astro/'));

function answerLivePage(request, clientId) {
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return undefined;
  if (request.method === 'GET' && request.destination && mayBeKept(pathname)) {
    return keptFile(request, pathname);
  }
  const grant = grants.get(clientId);
  if (!grant || request.mode === 'no-cors' || request.destination || pathname === '/api/app-lock') {
    return undefined;
  }
  return withAppLockGrant(request, clientId, grant);
}

async function withAppLockGrant(request, clientId, grant) {
  const headers = new Headers(request.headers);
  headers.set('X-Allowealth-App-View', grant.token);
  const signal = AbortSignal.any([request.signal, grant.lifetime.signal]);
  const response = await fetch(new Request(request, { headers, redirect: 'manual', signal }));
  if (response.status === 423 || response.status === 401) {
    (await self.clients.get(clientId))?.postMessage({ type: 'app-lock-required' });
  }
  if (grants.get(clientId) !== grant) return new Response(null, { status: 423 });
  return response;
}

async function cacheShellForSavedCopy() {
  if (await savedCopy()) await cacheOfflineFiles('shell');
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    cacheShellForSavedCopy().catch((error) => {
      if (self.registration.active) throw error;
    })
  );
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    within(LIVE_WAIT_MS, readStorage())
      .catch(() => {})
      .then(() => self.clients.claim())
  )
);

self.addEventListener('message', (event) => {
  if (!event.source?.id) return;
  const [port] = event.ports;
  if (event.data?.type === 'offline-reader-prepare') {
    preparedAt = Date.now();
    event.waitUntil(
      cacheOfflineFiles('files').then(
        () => port?.postMessage(OFFLINE_BUILD),
        () => port?.postMessage(null)
      )
    );
    return;
  }
  if (event.data?.type === 'offline-copy-open') {
    event.waitUntil(
      noteOfflineView(event.source.id).then(
        () => port?.postMessage(true),
        () => port?.postMessage(false)
      )
    );
    return;
  }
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
  port?.postMessage(null);
});

self.addEventListener('fetch', (event) => {
  const { request, clientId } = event;
  if (request.mode === 'navigate') {
    if (new URL(request.url).origin !== self.location.origin) return;
    event.respondWith(answerNavigation(request));
    event.waitUntil(dropUnusedFiles().catch(() => {}));
    return;
  }
  if (offlineViews.size === 0 && (storageRead || isRead(request))) {
    const answer = answerLivePage(request, clientId);
    if (answer) event.respondWith(answer);
    return;
  }
  event.respondWith(
    (async () => {
      await liveWait;
      if (await isRefusedOffline(request, clientId)) return Response.error();
      return answerLivePage(request, clientId) ?? fetch(request);
    })()
  );
});
