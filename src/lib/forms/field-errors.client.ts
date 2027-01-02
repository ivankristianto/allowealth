export type FieldErrors = Record<string, string>;

let untilBlur: AbortController | null = null;

function control(form: HTMLFormElement, name: string): HTMLElement | null {
  const item = form.elements.namedItem(name);
  return item instanceof HTMLElement ? item : null;
}

function setError(slot: HTMLElement, input: HTMLElement | null, message: string): void {
  slot.textContent = message;
  slot.hidden = message === '';
  input?.setAttribute('aria-invalid', String(message !== ''));
}

function revealField(input: HTMLElement, field: HTMLElement): void {
  input.focus({ preventScroll: true });
  field.scrollIntoView({
    block: window.matchMedia('(pointer: coarse)').matches ? 'start' : 'nearest',
  });
  untilBlur?.abort();
  const reveal = new AbortController();
  const { signal } = reveal;
  untilBlur = reveal;
  input.addEventListener('blur', () => reveal.abort(), { signal });
  window.visualViewport?.addEventListener(
    'resize',
    () => field.scrollIntoView({ block: 'nearest' }),
    { signal }
  );
}

export function showFieldErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  let first: { input: HTMLElement; slot: HTMLElement } | null = null;
  for (const slot of form.querySelectorAll<HTMLElement>('[data-field-error]')) {
    const name = slot.dataset.fieldError ?? '';
    const message = errors[name] ?? '';
    const input = control(form, name);
    setError(slot, input, message);
    if (message !== '' && input) first ??= { input, slot };
  }
  if (first) revealField(first.input, first.slot.parentElement ?? first.input);
  return first !== null;
}

export function refreshFieldErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  let anyLeft = false;
  for (const slot of form.querySelectorAll<HTMLElement>('[data-field-error]:not([hidden])')) {
    const name = slot.dataset.fieldError ?? '';
    const message = errors[name] ?? '';
    setError(slot, control(form, name), message);
    anyLeft ||= message !== '';
  }
  return anyLeft;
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
    if (slot) setError(slot, input, '');
  });
}
