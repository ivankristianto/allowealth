import {
  clearFieldErrors,
  type FieldErrors,
  refreshFieldErrors,
  showFieldErrors,
} from './field-errors.client';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

interface FieldRules {
  missing?: Record<string, string | (() => string)>;
  check?: () => FieldErrors;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

function limits(min: string, max: string, above: string, below: string): string {
  if (min && max) return ` from ${min} to ${max}`;
  if (min) return `, ${min} or ${above}`;
  return max ? `, ${max} or ${below}` : '';
}

function numberMessage({ min, max, step }: HTMLInputElement): string {
  const kind = Number.isInteger(Number(step || 1)) ? 'whole number' : 'number';
  return `Enter a ${kind}${limits(min, max, 'more', 'less')}.`;
}

function dateMessage({ min, max }: HTMLInputElement): string {
  const day = (value: string) => value && DATE_FORMAT.format(new Date(value));
  return `Choose a date${limits(day(min), day(max), 'later', 'earlier')}.`;
}

function typeMessage(field: Field): string {
  if (field.type === 'number') return numberMessage(field as HTMLInputElement);
  if (field.type === 'date') return dateMessage(field as HTMLInputElement);
  if (field.type === 'email') return 'Enter a full email address, such as name@example.com.';
  return field.validity.valueMissing ? 'Fill in this field.' : field.validationMessage;
}

function lengthMessage(field: HTMLInputElement | HTMLTextAreaElement): string {
  return field.validity.tooShort
    ? `Use at least ${field.minLength} characters. You typed ${field.value.length}.`
    : `Use ${field.maxLength} characters or fewer.`;
}

function ruleErrors(
  form: HTMLFormElement,
  missing: NonNullable<FieldRules['missing']>
): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of Array.from(form.elements) as Field[]) {
    if (!field.willValidate || field.validity.valid || !field.checkVisibility()) continue;
    const name = field.name || field.id;
    const { badInput, valueMissing, tooShort, tooLong } = field.validity;
    const whenMissing = valueMissing && !badInput ? missing[name] : undefined;
    if (whenMissing) {
      errors[name] = typeof whenMissing === 'string' ? whenMissing : whenMissing();
    } else if (tooShort || tooLong) {
      errors[name] = lengthMessage(field as HTMLInputElement);
    } else {
      errors[name] = typeMessage(field);
    }
  }
  return errors;
}

export function fieldRules(form: HTMLFormElement, { missing = {}, check }: FieldRules = {}) {
  const errors = () => ({ ...ruleErrors(form, missing), ...check?.() });
  const refresh = () => refreshFieldErrors(form, errors());
  const clear = () => clearFieldErrors(form);
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  form.addEventListener('reset', clear);
  form.closest('dialog')?.addEventListener('close', clear);
  const refuse = () => {
    const found = errors();
    showFieldErrors(form, found);
    return Object.keys(found).length > 0;
  };
  return { refuse, clear };
}
