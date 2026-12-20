import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { csrfFetch } from '@/lib/csrf-client';
import {
  APP_LOCK_API,
  APP_LOCK_GRANT,
  APP_LOCK_PAGE,
  APP_LOCK_RETURN,
  APP_LOCK_SIGN_OUT,
  APP_LOCK_TICKET,
  type AppLockAction,
} from './protocol';

export function isInstalledApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

const LOCK_EVENT = 'allowealth.app-lock-event';
let publishedLockEvent: string | undefined;

export function readLastLockEvent() {
  try {
    return localStorage.getItem(LOCK_EVENT);
  } catch {
    return null;
  }
}

export function publishAppLockEvent(action: 'enabled' | 'disabled' | 'lock' | 'sign-out') {
  const event = action + ':' + crypto.randomUUID();
  publishedLockEvent = event;
  try {
    localStorage.setItem(LOCK_EVENT, event);
  } catch {
    // Some installed contexts share the message channel but restrict browser storage.
  }
  if ('BroadcastChannel' in window) {
    const channel = new BroadcastChannel(LOCK_EVENT);
    channel.postMessage(event);
    channel.close();
  }
}

export function isAppLockSignOutPending(intent: string) {
  return Boolean(
    intent &&
    document.cookie.split(';').some((entry) => entry.trim() === APP_LOCK_SIGN_OUT + '=' + intent)
  );
}

export function setAppLockSignOutPending(intent: string) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie =
    APP_LOCK_SIGN_OUT +
    '=' +
    intent +
    '; Path=/; SameSite=Lax' +
    (intent ? '; Max-Age=34560000' : '; Max-Age=0') +
    secure;
}

export function onAppLockEvent(handle: (action: string) => void) {
  let last = readLastLockEvent();
  function update(value: unknown) {
    if (
      typeof value !== 'string' ||
      value === last ||
      value === publishedLockEvent ||
      !value.includes(':')
    )
      return;
    last = value;
    handle(value.split(':')[0]);
  }
  if ('BroadcastChannel' in window) {
    const channel = new BroadcastChannel(LOCK_EVENT);
    channel.addEventListener('message', (event) => update(event.data));
  }
  window.addEventListener('storage', (event) => {
    if (event.key === LOCK_EVENT) update(event.newValue);
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) update(readLastLockEvent());
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) update(readLastLockEvent());
  });
}

export async function requireAppLockWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !('PublicKeyCredential' in window) ||
    !('BroadcastChannel' in window)
  )
    return false;
  const workerURL = new URL('/app-lock-worker.js', location.origin).href;
  const ownsPage = () => navigator.serviceWorker.controller?.scriptURL === workerURL;
  if (ownsPage()) return true;
  await navigator.serviceWorker.register('/app-lock-worker.js', { scope: '/' });
  if (ownsPage()) return true;
  return await new Promise<boolean>((resolve) => {
    function done() {
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener('controllerchange', done);
      resolve(ownsPage());
    }
    const timeout = window.setTimeout(done, 3000);
    navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
  });
}

export function appLockRequest(
  body: object,
  options: { grant?: string; signal?: AbortSignal; keepalive?: boolean } = {}
) {
  const { grant, signal, keepalive } = options;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (grant) headers.set(APP_LOCK_GRANT, grant);
  return csrfFetch(APP_LOCK_API, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
    keepalive,
    redirect: 'error',
  });
}

export async function confirmAppLock(action: AppLockAction, signal: AbortSignal, grant?: string) {
  const requestOptions = { signal, grant };
  try {
    const { startAuthentication, WebAuthnAbortService } = await import('@simplewebauthn/browser');
    const returnKey = new URL(location.href).searchParams.get(APP_LOCK_RETURN);
    const begin = await appLockRequest({ operation: 'begin', action, returnKey }, requestOptions);
    if (begin.status === 401) return { status: 'expired' as const };
    if (!begin.ok) return { status: 'unavailable' as const };
    const { attempt, options } = (await begin.json()) as {
      attempt: string;
      options: PublicKeyCredentialRequestOptionsJSON;
    };
    signal.throwIfAborted();
    const cancel = () => WebAuthnAbortService.cancelCeremony();
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const response = await startAuthentication({ optionsJSON: options });
      signal.throwIfAborted();
      const finish = await appLockRequest(
        { operation: 'finish', attempt, response },
        requestOptions
      );
      if (finish.status === 401) return { status: 'expired' as const };
      if (!finish.ok) return { status: 'unavailable' as const };
      const { ticket, target } = (await finish.json()) as { ticket?: string; target?: string };
      return { status: 'verified' as const, ticket, target };
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  } catch (error) {
    return {
      status:
        signal.aborted ||
        (error instanceof Error &&
          (error.name === 'NotAllowedError' ||
            (error.cause instanceof Error && error.cause.name === 'NotAllowedError')))
          ? ('cancelled' as const)
          : ('unavailable' as const),
    };
  }
}

export function takeAppLockGrant() {
  return document.querySelector<HTMLMetaElement>('meta[name="app-lock-view"]')?.content;
}

export function openAppLockView(ticket: string, path = '') {
  const fallback =
    document.querySelector<HTMLElement>('[data-app-lock]')?.dataset.destination || '/dashboard';
  const target = new URL(path || fallback, location.origin);
  if (target.origin !== location.origin || target.pathname === APP_LOCK_PAGE) return;
  target.searchParams.set(APP_LOCK_TICKET, ticket);
  location.replace(target);
}
