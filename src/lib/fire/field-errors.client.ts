/** Shows validation messages under their fields and marks the fields invalid for assistive tech. */
import type { FieldErrors } from './form-rules';

function control(form: HTMLFormElement, name: string): HTMLElement | null {
  const item = form.elements.namedItem(name);
  return item instanceof HTMLElement ? item : null;
}

/** Marks every field in `errors`, clears the rest, focuses the first bad one. True when any failed. */
export function showFieldErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  let first: HTMLElement | null = null;
  for (const slot of form.querySelectorAll<HTMLElement>('[data-field-error]')) {
    const name = slot.dataset.fieldError ?? '';
    const message = errors[name] ?? '';
    const input = control(form, name);
    slot.textContent = message;
    slot.hidden = message === '';
    input?.setAttribute('aria-invalid', message === '' ? 'false' : 'true');
    if (message !== '' && !first) first = input;
  }
  first?.focus();
  return first !== null;
}

export function clearFieldErrors(form: HTMLFormElement): void {
  showFieldErrors(form, {});
}
