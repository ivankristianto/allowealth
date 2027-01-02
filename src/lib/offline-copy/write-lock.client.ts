const LOCK_TIMEOUT_MS = 3000;

export function lockWritesInWorker(): Promise<boolean> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(false);
  return new Promise((resolve) => {
    const answer = new MessageChannel();
    const timer = setTimeout(() => resolve(false), LOCK_TIMEOUT_MS);
    answer.port1.onmessage = (event) => {
      clearTimeout(timer);
      answer.port1.close();
      resolve(event.data === true);
    };
    worker.postMessage({ type: 'offline-copy-open' }, [answer.port2]);
  });
}

export function refuseRequests(message: string, onRefused: () => void): void {
  const refused = () => {
    onRefused();
    return new DOMException(message, 'NotAllowedError');
  };
  const refuse = () => {
    throw refused();
  };
  const replace = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, { value, writable: false, configurable: false });

  replace(window, 'fetch', () => Promise.reject(refused()));
  const openNothing = () => {
    onRefused();
    return null;
  };
  replace(window, 'open', openNothing);
  replace(Document.prototype, 'open', openNothing);
  for (const name of [
    'WebSocket',
    'EventSource',
    'WebTransport',
    'Worker',
    'SharedWorker',
    'fetchLater',
  ]) {
    replace(window, name, refuse);
  }
  replace(XMLHttpRequest.prototype, 'open', refuse);
  replace(XMLHttpRequest.prototype, 'send', refuse);
  replace(Navigator.prototype, 'sendBeacon', () => {
    onRefused();
    return false;
  });
  replace(HTMLFormElement.prototype, 'submit', onRefused);
  replace(HTMLFormElement.prototype, 'requestSubmit', onRefused);

  const store = Storage.prototype.setItem;
  replace(Storage.prototype, 'setItem', function (this: Storage, key: string, value: string) {
    if (this !== localStorage) store.call(this, key, value);
  });
}
