import { fieldRules } from '@/lib/forms/field-rules.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { type EnvelopeState, envelopeState, openPages } from './envelope';
import { formatSavedTime } from './saved-time';
import { showSavedPages } from './show-pages.client';
import { lockWritesInWorker } from './write-lock.client';
import {
  deleteOfflineCopy,
  onOfflineCopyChange,
  readOfflineCopy,
  type StoredOfflineCopy,
} from './store.client';

const READER_PATH = '/offline';
const LIVE_CHECK_MS = 5000;

type Screen = 'message' | 'unlock';

const MESSAGES = {
  none: {
    title: 'You’re offline',
    text: 'There’s no saved copy on this phone. Save one before your next trip: Settings, then Offline copy.',
  },
  deleted: {
    title: 'The copy is deleted',
    text: 'You can save a new one when you’re online: Settings, then Offline copy.',
  },
  expired: {
    title: 'The copy was too old',
    text: 'It was saved more than 7 days ago, so it has been deleted. Save a new one when you’re online.',
  },
  'other-version': {
    title: 'You need a new copy',
    text: 'This one was saved by a different version of Allowealth and can’t be opened. Save a new one when you’re online: Settings, then Offline copy.',
  },
  damaged: {
    title: 'This copy is damaged',
    text: 'It can’t be opened. Delete it and save a new one when you’re online.',
  },
} as const;

onPageReady((signal) => {
  const root = document.querySelector<HTMLElement>('[data-offline-reader]');
  if (!root || window.top !== window.self) return;
  const find = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-${name}]`)!;
  const header = find('copy-header');
  const backOnline = find('back-online');
  const message = find('message');
  const form = find<HTMLFormElement>('unlock-form');
  const password = find<HTMLInputElement>('password');
  const showPassword = find<HTMLInputElement>('show-password');
  const unlock = find<HTMLButtonElement>('unlock');
  const status = find('unlock-status');
  const deleteDialog = document.querySelector<HTMLDialogElement>('[data-delete-dialog]')!;

  const rules = fieldRules(form, {
    missing: { 'copy-password': 'Enter the password for this copy.' },
  });
  let copy: StoredOfflineCopy | undefined;
  let attempt = 0;
  let refresh = 0;
  function show(screen: Screen) {
    message.hidden = screen !== 'message';
    form.hidden = screen !== 'unlock';
    header.hidden = !copy;
    if (copy) find('saved-time').textContent = formatSavedTime(copy.savedAt);
  }

  function showMessage(kind: keyof typeof MESSAGES) {
    find('message-title').textContent =
      kind === 'none' && navigator.onLine ? 'Can’t reach Allowealth' : MESSAGES[kind].title;
    find('message-text').textContent = MESSAGES[kind].text;
    find('message-delete').hidden = kind !== 'damaged' && kind !== 'other-version';
    show('message');
  }

  function forgetContents() {
    attempt += 1;
    password.value = '';
    password.type = 'password';
    showPassword.checked = false;
    unlock.disabled = false;
    status.textContent = '';
    rules.clear();
  }

  function lock() {
    forgetContents();
    if (copy) show('unlock');
  }

  async function reload(kindWhenGone: 'none' | 'deleted' = 'none') {
    const current = ++refresh;
    let state: EnvelopeState | 'none';
    let stored: StoredOfflineCopy | undefined;
    try {
      stored = await readOfflineCopy();
      state = stored ? envelopeState(stored) : 'none';
      if (state === 'expired') {
        copy = undefined;
        await deleteOfflineCopy();
      }
    } catch {
      state = 'damaged';
    }
    if (current !== refresh) return;
    forgetContents();
    copy = state === 'ready' ? stored : undefined;
    if (state === 'ready') show('unlock');
    else showMessage(state === 'none' ? kindWhenGone : state);
  }

  async function open() {
    const opening = copy;
    if (!opening || unlock.disabled) return;
    if (envelopeState(opening) !== 'ready') return reload();
    status.textContent = '';
    if (rules.refuse()) return;
    const current = ++attempt;
    unlock.disabled = true;
    status.textContent = 'Opening the copy.';
    const opened = await openPages(opening, password.value).catch(() => null);
    if (current !== attempt || document.hidden) return;
    unlock.disabled = false;
    if (!opened) {
      status.textContent =
        'That password didn’t open the copy. Check it and try again. If you’re sure it’s right, the copy is damaged: delete it and save a new one when you’re online.';
      password.select();
      return;
    }
    unlock.disabled = true;
    const writesLocked = await lockWritesInWorker();
    if (current !== attempt || document.hidden) return;
    if (!writesLocked) {
      unlock.disabled = false;
      status.textContent =
        'This browser can’t block changes from the copy yet. Close Allowealth, open it again and try once more.';
      return;
    }
    forgetContents();
    unlock.disabled = true;
    showSavedPages(opening, opened);
  }

  function openLiveApp() {
    forgetContents();
    if (location.pathname.startsWith(READER_PATH)) location.replace('/');
    else location.reload();
  }

  const isInUse = () => unlock.disabled || password.value !== '';

  async function checkLiveApp() {
    if (!navigator.onLine) {
      backOnline.hidden = true;
      return;
    }
    if (document.hidden) return;
    const reachable = await fetch('/api/ready', {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(LIVE_CHECK_MS),
    }).then(
      (response) => response.ok,
      () => false
    );
    const openedByAddress = location.pathname.startsWith(READER_PATH) && Boolean(copy);
    if (reachable && !isInUse() && !openedByAddress && !deleteDialog.open) openLiveApp();
    else backOnline.hidden = !reachable || !copy;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void open();
  });
  showPassword.addEventListener('change', () => {
    password.type = showPassword.checked ? 'text' : 'password';
  });
  for (const button of root.querySelectorAll('[data-open-live]')) {
    button.addEventListener('click', openLiveApp);
  }
  for (const button of root.querySelectorAll('[data-delete-copy]')) {
    button.addEventListener('click', () => deleteDialog.showModal());
  }
  deleteDialog.addEventListener('close', async () => {
    if (deleteDialog.returnValue !== 'delete') return;
    deleteDialog.returnValue = '';
    copy = undefined;
    try {
      await deleteOfflineCopy();
      await reload('deleted');
    } catch {
      await reload();
      status.textContent = 'The copy could not be deleted. Try again.';
    }
  });

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        if (unlock.disabled) lock();
      } else {
        if (!isInUse()) void reload();
        void checkLiveApp();
      }
    },
    { signal }
  );
  window.addEventListener('pagehide', lock, { signal });
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) void reload();
    },
    { signal }
  );
  window.addEventListener('online', () => void checkLiveApp(), { signal });
  window.addEventListener('offline', () => void checkLiveApp(), { signal });
  onOfflineCopyChange(() => {
    if (copy) void reload();
  }, signal);
  const liveTimer = setInterval(() => void checkLiveApp(), LIVE_CHECK_MS);
  signal.addEventListener('abort', () => clearInterval(liveTimer), { once: true });

  void reload().then(checkLiveApp);
});
