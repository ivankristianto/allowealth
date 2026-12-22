import { scheduleEntries, type FieldRule } from '@/lib/calculators/scenario';
import { parsePastedAmount } from '@/lib/calculators/pasted-amount';
import { termText } from '@/lib/calculators/wording';
import type { Currency } from '@/lib/constants/currency';
import { storedAmountInput } from '@/lib/formatting/amount-input';
import {
  formatRateForDisplay,
  plainRate,
  rateInput,
  showRateError,
} from '@/lib/formatting/rate-input';

export interface FieldBinding {
  read: () => string;
  write: (plain: string) => void;
  showError: (message: string | null, errors?: Record<string, string>) => void;
  focus: () => void;
}

type Binder = (field: HTMLElement, currency: Currency) => FieldBinding;

function showFieldError(field: HTMLElement, message: string | null): void {
  const error = field.querySelector<HTMLElement>('[data-field-error]');
  if (error) {
    error.textContent = message ?? '';
    error.hidden = !message;
  }
  for (const input of field.querySelectorAll('input:not([data-calc-slider])')) {
    input.setAttribute('aria-invalid', String(Boolean(message)));
    input.classList.toggle('input-invalid', Boolean(message));
  }
}

const bindAmount: Binder = (field, currency) => {
  const input = field.querySelector<HTMLInputElement>('[data-amount-input]')!;
  const amount = storedAmountInput(input, currency);
  input.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text') ?? '';
    const replacesAll = (input.selectionEnd ?? 0) - (input.selectionStart ?? 0);
    if (!text || replacesAll < input.value.length) return;
    event.preventDefault();
    const pasted = parsePastedAmount(text, currency);
    if (pasted === null) {
      showFieldError(field, `That is not an amount in ${currency}. The field was not changed.`);
      return;
    }
    amount.showStored(pasted, currency);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return {
    read: () => amount.plain().replace(/\.$/, ''),
    write: (plain) => amount.showStored(plain, currency),
    showError: (message) => showFieldError(field, message),
    focus: () => input.focus(),
  };
};

const COMMON_RATE_MAX = 20;
const HIGHEST_RATE = 99.9999;
const HIGHEST_NOTCH = 99.75;
const NOTCHES_PER_PERCENT = 4;

export function rateNotch(moved: number, from: number, dragging: boolean): number {
  const isStep = !dragging && Math.abs(moved - from) < 1 / NOTCHES_PER_PERCENT;
  const notch = !isStep
    ? Math.round(moved * NOTCHES_PER_PERCENT)
    : moved > from
      ? Math.floor(from * NOTCHES_PER_PERCENT) + 1
      : Math.ceil(from * NOTCHES_PER_PERCENT) - 1;
  return Math.min(Math.max(notch / NOTCHES_PER_PERCENT, 0), HIGHEST_NOTCH);
}

const bindRate: Binder = (field, currency) => {
  const input = field.querySelector<HTMLInputElement>('[data-rate-input]')!;
  const slider = field.querySelector<HTMLInputElement>('[data-calc-slider]')!;
  const formatter = rateInput(input, currency);
  const read = () => plainRate(input.value).replace(/\.$/, '');
  const write = (plain: string) => {
    input.value = formatRateForDisplay(plain, currency);
    formatter.updateCurrency(currency);
  };
  let dragging = false;
  const place = (rate: string) => {
    slider.value = rate;
    slider.setAttribute('aria-valuetext', `${input.value || '0'}%`);
  };
  const syncSlider = () => {
    const rate = read() || '0';
    slider.max = String(Number(rate) > COMMON_RATE_MAX ? HIGHEST_RATE : COMMON_RATE_MAX);
    place(rate);
  };
  input.addEventListener('input', syncSlider);
  slider.addEventListener('pointerdown', () => {
    dragging = true;
  });
  for (const end of ['pointerup', 'pointercancel', 'change']) {
    slider.addEventListener(end, () => {
      dragging = false;
    });
  }
  slider.addEventListener('input', () => {
    const notch = rateNotch(Number(slider.value), Number(read()), dragging);
    const rate = String(Math.min(notch, Number(slider.max)));
    write(rate);
    place(rate);
  });
  return {
    read,
    write: (plain) => {
      write(plain);
      syncSlider();
    },
    showError: (message) => showRateError(input, message),
    focus: () => input.focus(),
  };
};

const bindTerm: Binder = (field) => {
  const years = field.querySelector<HTMLInputElement>('[data-calc-part="years"]')!;
  const months = field.querySelector<HTMLInputElement>('[data-calc-part="months"]')!;
  const slider = field.querySelector<HTMLInputElement>('[data-calc-slider]');
  const read = () =>
    years.value === '' && months.value === ''
      ? ''
      : String(Number(years.value) * 12 + Number(months.value));
  const syncSlider = () => {
    if (!slider) return;
    const total = Number(read());
    slider.min = total % 12 > 0 ? '0' : '1';
    slider.value = String(Math.floor(total / 12));
    slider.setAttribute('aria-valuetext', termText(total) || 'Not set');
  };
  const write = (plain: string) => {
    years.value = plain === '' ? '' : String(Math.floor(Number(plain) / 12));
    months.value = plain === '' ? '' : String(Number(plain) % 12);
    syncSlider();
  };
  for (const part of [years, months]) {
    part.addEventListener('input', () => {
      part.value = part.value.replace(/\D/g, '');
      syncSlider();
    });
  }
  months.addEventListener('change', () => write(read()));
  slider?.addEventListener('input', () => {
    years.value = slider.value;
    if (months.value === '' || years.value === slider.max) months.value = '0';
    syncSlider();
  });
  return {
    read,
    write,
    showError: (message) => showFieldError(field, message),
    focus: () => years.focus(),
  };
};

const bindChoice: Binder = (field) => {
  const select = field.querySelector('select')!;
  return {
    read: () => select.value,
    write: (plain) => {
      select.value = plain;
    },
    showError: () => {},
    focus: () => select.focus(),
  };
};

const bindQuestion: Binder = (field) => {
  const radios = [...field.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const checked = () => radios.find((radio) => radio.checked) ?? radios[0]!;
  return {
    read: () => checked().value,
    write: (plain) => {
      for (const radio of radios) radio.checked = radio.value === plain;
    },
    showError: () => {},
    focus: () => checked().focus(),
  };
};

function bindSchedule(
  field: HTMLElement,
  currency: Currency,
  kind: 'rate' | 'amount'
): FieldBinding {
  const template = field.querySelector('template')!;
  const entries = field.querySelector<HTMLElement>('[data-entries]')!;
  const add = field.querySelector<HTMLButtonElement>('[data-add]')!;
  const rows: { time: FieldBinding; value: FieldBinding }[] = [];
  let serial = 0;
  const numberRow = (row: Element, index: number) => {
    for (const number of row.querySelectorAll('[data-number]'))
      number.textContent = String(index + 1);
    const legend = row.querySelector('legend');
    if (!legend) return;
    for (const input of row.querySelectorAll('input')) {
      const label =
        input.dataset.entryLabel ??
        input.getAttribute('aria-label') ??
        input.labels?.[0]?.textContent?.trim();
      if (!label) continue;
      input.dataset.entryLabel = label;
      input.setAttribute('aria-label', label + ', ' + legend.textContent?.trim());
    }
  };
  const changed = () => field.dispatchEvent(new Event('input', { bubbles: true }));
  function append(time = '', amount = '') {
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    serial++;
    for (const element of row.querySelectorAll('[id],[for],[aria-describedby]')) {
      for (const attr of ['id', 'for', 'aria-describedby']) {
        const id = element.getAttribute(attr);
        if (id) element.setAttribute(attr, `entry-${serial}-${id}`);
      }
    }
    entries.append(row);
    numberRow(row, rows.length);
    const binding = {
      time: bindTerm(row.querySelector('[data-calc-field="time"]')!, currency),
      value: BINDERS[kind](row.querySelector('[data-calc-field="value"]')!, currency),
    };
    binding.time.write(time);
    binding.value.write(amount);
    rows.push(binding);
    row.querySelector('[data-remove]')!.addEventListener('click', () => {
      const index = rows.indexOf(binding);
      rows.splice(index, 1);
      row.remove();
      [...entries.children].forEach(numberRow);
      changed();
      if (rows[index]) rows[index].time.focus();
      else add.focus();
    });
    return binding;
  }
  add.addEventListener('click', () => {
    append().time.focus();
    changed();
  });
  return {
    read: () => rows.map((row) => row.time.read() + ':' + row.value.read()).join(','),
    write: (plain) => {
      entries.replaceChildren();
      rows.length = 0;
      for (const { time, amount } of scheduleEntries(plain)) append(time, amount);
    },
    showError: (_, errors) =>
      rows.forEach((row, index) => {
        const prefix = field.dataset.calcField + '.' + index + '.';
        row.time.showError(errors?.[prefix + 'time'] ?? null);
        row.value.showError(errors?.[prefix + 'value'] ?? null);
      }),
    focus: () => add.focus(),
  };
}

const BINDERS: Record<Exclude<FieldRule['kind'], 'schedule'>, Binder> = {
  amount: bindAmount,
  rate: bindRate,
  term: bindTerm,
  choice: bindChoice,
  question: bindQuestion,
};

export function bindFields(
  form: HTMLElement,
  rules: Readonly<Record<string, FieldRule>>,
  currency: Currency
): Record<string, FieldBinding> {
  const bindings = Object.entries(rules).map(([name, rule]) => {
    const field = form.querySelector<HTMLElement>(`[data-calc-field="${name}"]`);
    if (!field) throw new Error(`Calculator field "${name}" is not on the page`);
    const binding =
      rule.kind === 'schedule'
        ? bindSchedule(field, currency, rule.value)
        : BINDERS[rule.kind](field, currency);
    const disclosure = field.closest('details');
    if (!disclosure) return [name, binding] as const;
    return [
      name,
      {
        ...binding,
        showError: (message: string | null, errors?: Record<string, string>) => {
          binding.showError(message, errors);
          if (message || Object.keys(errors ?? {}).some((key) => key.startsWith(name + '.')))
            disclosure.open = true;
        },
        write: (plain: string) => {
          binding.write(plain);
          if (plain) disclosure.open = true;
        },
      },
    ] as const;
  });
  return Object.fromEntries(bindings);
}
