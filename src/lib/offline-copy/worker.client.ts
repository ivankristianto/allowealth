const WORKER_PATH = '/app-lock-worker.js';
const PREPARE_TIMEOUT_MS = 60_000;

function settled(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') resolve();
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

function askForReader(worker: ServiceWorker): Promise<string | undefined> {
  return new Promise((resolve) => {
    const answer = new MessageChannel();
    answer.port1.onmessage = (event) => {
      answer.port1.close();
      resolve(typeof event.data === 'string' ? event.data : undefined);
    };
    worker.postMessage({ type: 'offline-reader-prepare' }, [answer.port2]);
  });
}

async function prepare(): Promise<string | undefined> {
  const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: '/' });
  await registration.update();
  const incoming = registration.installing ?? registration.waiting;
  if (incoming) await settled(incoming);
  return registration.active ? askForReader(registration.active) : undefined;
}

export function prepareOfflineReader(): Promise<string | undefined> {
  const timeout = new Promise<undefined>((resolve) =>
    setTimeout(() => resolve(undefined), PREPARE_TIMEOUT_MS)
  );
  return Promise.race([prepare(), timeout]).catch(() => undefined);
}
