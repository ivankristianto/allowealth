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

/**
 * Clears a field's error as soon as its value is valid again, without waiting for the next
 * save. Only fields already marked invalid are touched, so nothing new appears while typing.
 */
export function clearErrorsWhenFixed(form: HTMLFormElement, validate: () => FieldErrors): void {
  form.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLElement) || input.getAttribute('aria-invalid') !== 'true') return;
    const name = input.getAttribute('name') ?? '';
    if (name in validate()) return;
    const slot = form.querySelector<HTMLElement>(`[data-field-error="${CSS.escape(name)}"]`);
    if (slot) {
      slot.textContent = '';
      slot.hidden = true;
    }
    input.setAttribute('aria-invalid', 'false');
  });
}
