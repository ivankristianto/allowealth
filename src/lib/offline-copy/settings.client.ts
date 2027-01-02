import { isInstalledApp } from '@/lib/app-lock/browser.client';
import { setButtonLoading } from '@/lib/client-utils';
import { refreshFieldErrors, showFieldErrors } from '@/lib/forms/field-errors.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { envelopeState, sealPages } from './envelope';
import { capturePages, OtherOwnerError } from './capture.client';
import { copyPasswordErrors } from './password-errors';
import { formatSavedDay, formatSavedTime } from './saved-time';
import {
  currentOfflineCopyOwner,
  deleteOfflineCopy,
  offlineCopyRevision,
  onOfflineCopyChange,
  readOfflineCopy,
  storeOfflineCopy,
} from './store.client';
import { prepareOfflineReader } from './worker.client';

class SaveProblem extends Error {}

const STORE_CHECK_MS = 1000;
const SAVED = 'Saved. Try it once before your trip: turn on airplane mode and open Allowealth.';
const SAVE_STARTED_KEY = 'offline-copy-save-started';

function hasUsableCopy(): Promise<boolean> {
  return Promise.race([
    readOfflineCopy().then(
      (copy) => copy !== undefined && envelopeState(copy) === 'ready',
      () => false
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), STORE_CHECK_MS)),
  ]);
}

function takeUnseenSave(): number | null {
  const started = sessionStorage.getItem(SAVE_STARTED_KEY);
  sessionStorage.removeItem(SAVE_STARTED_KEY);
  return started === null ? null : Number(started);
}

const isCovered = () => document.documentElement.hasAttribute('data-app-lock-shielded');

function problemText(error: unknown): string {
  if (error instanceof SaveProblem) return error.message;
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'There is not enough free space on this phone. Free some space and try again.';
  }
  return 'The copy could not be saved. Try again.';
}

onPageReady((signal) => {
  const root = document.querySelector<HTMLElement>('[data-offline-copy-settings]');
  if (!root) return;
  const form = root.querySelector<HTMLFormElement>('[data-save-offline-copy]')!;
  const password = form.querySelector<HTMLInputElement>('[data-copy-password]')!;
  const repeat = form.querySelector<HTMLInputElement>('[data-copy-repeat]')!;
  const showPassword = form.querySelector<HTMLInputElement>('[data-copy-show]')!;
  const progress = form.querySelector('progress')!;
  const status = form.querySelector<HTMLElement>('[data-copy-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-save-label]')!;
  const saveArea = form.querySelector<HTMLElement>('[data-save-area]')!;
  const pressedEarly = root.querySelector('[data-pressed-early]');
  const deleteStatus = root.querySelector<HTMLElement>('[data-delete-status]')!;
  const saved = root.querySelector<HTMLElement>('[data-saved-copy]')!;
  const remove = root.querySelector<HTMLButtonElement>('[data-delete-offline-copy]')!;
  root.querySelector<HTMLElement>('[data-browser-only]')!.hidden = isInstalledApp();
  let saving = false;

  function clearPasswords() {
    password.value = repeat.value = '';
    showPassword.checked = false;
    password.type = repeat.type = 'password';
  }

  async function showSavedCopy() {
    const [read] = await Promise.allSettled([readOfflineCopy()]);
    if (read.status === 'rejected') return;
    const copy = read.value;
    saved.hidden = !copy;
    if (!saving)
      submit.textContent = (copy ? submit.dataset.updateLabel : submit.dataset.saveLabel) ?? '';
    if (!copy) return;
    const otherVersion = envelopeState(copy) === 'other-version';
    root!.querySelector<HTMLElement>('[data-saved-usable]')!.hidden = otherVersion;
    root!.querySelector<HTMLElement>('[data-saved-other-version]')!.hidden = !otherVersion;
    root!.querySelector('[data-saved-time]')!.textContent = formatSavedTime(copy.savedAt);
    root!.querySelector('[data-saved-until]')!.textContent = formatSavedDay(copy.expiresAt);
  }

  function step(value: number, text: string) {
    progress.value = value;
    status.textContent = text;
  }

  async function save(secret: string) {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) {
      throw new SaveProblem('This browser can’t keep an offline copy.');
    }
    if (!navigator.onLine) {
      throw new SaveProblem('You’re offline. Connect to the internet and try again.');
    }
    const revision = await offlineCopyRevision();
    const build = await prepareOfflineReader();
    if (!build) {
      throw new SaveProblem('The offline page could not be saved on this phone. Try again.');
    }
    step(1, 'Getting your pages.');
    const owner = currentOfflineCopyOwner();
    if (!owner) throw new SaveProblem('Your session has ended. Sign in and try again.');
    const pages = await capturePages(owner, signal).catch((error) => {
      if (error instanceof OtherOwnerError) {
        throw new SaveProblem(
          'Someone else signed in on this phone. Reload the page and try again.'
        );
      }
      throw new SaveProblem('Your pages could not be loaded. Try again.');
    });
    step(2, 'Locking the copy with your password.');
    const envelope = await sealPages(pages, secret);
    signal.throwIfAborted();
    if ((await prepareOfflineReader()) !== build) {
      throw new SaveProblem('Allowealth was updated during the save. Save the copy again.');
    }
    if (!(await storeOfflineCopy({ ...envelope, owner, build }, revision))) {
      throw new SaveProblem('The copy was deleted while it was being saved. Save it again.');
    }
    void navigator.storage?.persist?.().catch(() => false);
  }

  async function reportUnseenSave() {
    const started = takeUnseenSave();
    if (started === null) return;
    const copy = await readOfflineCopy().catch(() => undefined);
    if (saving || signal.aborted) return;
    if (copy && copy.savedAt >= started) return announce(status, SAVED, true);
    const previous = (await hasUsableCopy()) ? ' Your previous copy is still here.' : '';
    announce(status, `The last save was interrupted, so nothing was saved.${previous}`, false);
  }

  const passwordErrors = () => copyPasswordErrors(password.value, repeat.value);

  function refusePasswords(): boolean {
    if (!showFieldErrors(form, passwordErrors())) return false;
    status.textContent = 'Nothing was saved. Correct the password above.';
    return true;
  }

  function announce(text: HTMLElement, message: string, succeeded: boolean) {
    text.textContent = message;
    addToast(message, succeeded ? 'success' : 'error');
  }

  form.addEventListener('input', () => {
    const wasRefused = form.querySelector('[data-field-error]:not([hidden])') !== null;
    if (wasRefused && !refreshFieldErrors(form, passwordErrors())) status.textContent = '';
  });
  showPassword.addEventListener('change', () => {
    password.type = repeat.type = showPassword.checked ? 'text' : 'password';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    pressedEarly?.remove();
    deleteStatus.textContent = '';
    if (saving || refusePasswords()) return;
    saving = remove.disabled = true;
    setButtonLoading(submit, true);
    progress.hidden = false;
    step(0, 'Preparing the offline page.');
    saveArea.scrollIntoView({ block: 'nearest' });
    let outcome = SAVED;
    let succeeded = false;
    sessionStorage.setItem(SAVE_STARTED_KEY, String(Date.now()));
    try {
      await save(password.value);
      succeeded = true;
      clearPasswords();
    } catch (error) {
      const problem = signal.aborted
        ? 'The copy was not saved, because you left the page.'
        : problemText(error);
      outcome = problem + ((await hasUsableCopy()) ? ' Your previous copy is still here.' : '');
    }
    if (isCovered()) return;
    sessionStorage.removeItem(SAVE_STARTED_KEY);
    progress.hidden = true;
    saving = remove.disabled = false;
    setButtonLoading(submit, false);
    announce(status, outcome, succeeded);
    await showSavedCopy();
    saveArea.scrollIntoView({ block: 'nearest' });
  });
  remove.addEventListener('click', async () => {
    pressedEarly?.remove();
    status.textContent = '';
    deleteStatus.textContent = 'Deleting the copy.';
    setButtonLoading(remove, true);
    const succeeded = await deleteOfflineCopy().then(
      () => true,
      () => false
    );
    setButtonLoading(remove, false);
    announce(
      deleteStatus,
      succeeded ? 'The copy is deleted.' : 'The copy could not be deleted. Try again.',
      succeeded
    );
    await showSavedCopy();
    if (succeeded) deleteStatus.focus({ preventScroll: true });
    deleteStatus.scrollIntoView({ block: 'center' });
  });
  window.addEventListener('pagehide', clearPasswords, { signal });
  signal.addEventListener('abort', clearPasswords, { once: true });
  onOfflineCopyChange(() => void showSavedCopy(), signal);
  void showSavedCopy();
  void reportUnseenSave();
});
