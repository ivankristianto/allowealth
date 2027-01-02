import { setButtonLoading } from '@/lib/client-utils';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { csrfFetch } from '@/lib/csrf-client';

interface ApiError {
  error?: { message?: string; details?: Array<{ message?: string }> };
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as ApiError | null;
  return body?.error?.details?.[0]?.message ?? body?.error?.message ?? fallback;
}

export function showError(
  target: Element | null,
  message: string,
  field?: HTMLElement | null
): void {
  if (!(target instanceof HTMLElement)) return;
  target.textContent = message;
  target.classList.remove('hidden');
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  } else {
    target.tabIndex = -1;
    target.focus();
  }
}

export function clearError(target: Element | null, field: HTMLElement): void {
  target?.classList.add('hidden');
  field.removeAttribute('aria-invalid');
}

export async function send(
  url: string,
  method: 'PUT' | 'POST' | 'DELETE',
  body: unknown,
  failure: string
): Promise<string | null> {
  const response = await csrfFetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!response) return `${failure} Check your connection and try again.`;
  return response.ok ? null : errorMessage(response, failure);
}

export async function whileWorking(
  button: HTMLButtonElement | null,
  work: () => Promise<void>
): Promise<void> {
  if (button?.disabled) return;
  const hadFocus = button !== null && document.activeElement === button;
  if (button) button.style.minWidth = `${button.offsetWidth}px`;
  setButtonLoading(button, true);
  try {
    await work();
  } finally {
    setButtonLoading(button, false);
    if (button) button.style.minWidth = '';
    if (hadFocus && document.activeElement === document.body) button.focus();
  }
}

export const whileSaving = (form: HTMLFormElement, save: () => Promise<void>): Promise<void> =>
  whileWorking(form.querySelector<HTMLButtonElement>('button[type="submit"]'), save);

export function termsCurrency(code: string): Currency {
  return isValidCurrency(code) ? code : 'IDR';
}
