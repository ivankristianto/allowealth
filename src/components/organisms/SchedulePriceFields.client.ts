import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import type { FieldErrors } from '@/lib/forms/field-errors.client';
import { formatStoredAmount, stripAmountFormatting } from '@/lib/formatting/amount-input';
import { attachRateFormatter, formatRateForDisplay, plainRate } from '@/lib/formatting/rate-input';
import { isValidAmount } from '@/lib/validation/amount';

const PERCENT_DECIMALS = 4;
const PERCENT_PATTERN = new RegExp(`^\\d{1,3}(\\.\\d{1,${PERCENT_DECIMALS}})?$`);
const AMOUNT_ERROR = 'Enter an amount above 0, with up to 2 decimals.';

const isPercent = (value: string) => PERCENT_PATTERN.test(value) && Number(value) > 0;
const trimmed = (value: number, decimals: number) => String(Number(value.toFixed(decimals)));

export function totalFromPercent(face: string, percent: string, currency: Currency): string {
  if (!isValidAmount(face) || !isPercent(percent)) return '';
  return trimmed((Number(face) * Number(percent)) / 100, CURRENCY_META[currency].decimals);
}

export function percentFromTotal(face: string, total: string): string {
  if (!isValidAmount(face) || !isValidAmount(total)) return '';
  return trimmed((Number(total) / Number(face)) * 100, PERCENT_DECIMALS);
}

export interface PriceFields {
  opened: (currency: Currency, hasMoneyMoved?: boolean) => void;
  currencyChanged: (currency: Currency) => void;
  errors: () => FieldErrors;
  refusesSave: () => FieldErrors;
}

export function attachPriceFields(form: HTMLFormElement): PriceFields | null {
  const field = (name: string) => {
    const control = form.elements.namedItem(name);
    return control instanceof HTMLInputElement ? control : null;
  };
  const face = field('principal');
  const total = field('purchase_price');
  const percent = field('price_percent');
  if (!face || !total || !percent) return null;

  let currency: Currency = 'IDR';
  let typedIn: 'total' | 'percent' | null = null;
  let stored = { face: '', total: '' };
  let hasAskedAboutPrice = false;
  let hasMoneyMoved = false;
  const formatter = attachRateFormatter(percent, currency);
  const plain = (input: HTMLInputElement) => stripAmountFormatting(input.value, currency);

  const showPercent = () => {
    percent.value = formatRateForDisplay(percentFromTotal(plain(face), plain(total)), currency);
  };
  const showTotal = () => {
    const amount = totalFromPercent(plain(face), plainRate(percent.value), currency);
    total.value = formatStoredAmount(amount, currency);
  };
  const follow = () => (typedIn === 'percent' ? showTotal() : showPercent());

  face.addEventListener('input', follow);
  total.addEventListener('input', () => {
    typedIn = 'total';
    showPercent();
  });
  percent.addEventListener('input', () => {
    typedIn = 'percent';
    showTotal();
  });

  const errors = (): FieldErrors => {
    const found: FieldErrors = {};
    if (plain(face) === '') found.principal = 'Enter the face value or amount placed.';
    else if (!isValidAmount(plain(face))) found.principal = AMOUNT_ERROR;
    const typedPercent = plainRate(percent.value);
    if (typedIn === 'percent' && typedPercent !== '' && !isPercent(typedPercent)) {
      const { decimalSeparator } = CURRENCY_META[currency];
      found.price_percent = `Enter a percent above 0 and below 1000, for example 98${decimalSeparator}5.`;
    } else if (plain(total) !== '' && !isValidAmount(plain(total))) {
      found.purchase_price = AMOUNT_ERROR;
    }
    return found;
  };

  return {
    opened: (next, moved = false) => {
      hasMoneyMoved = moved;
      currency = next;
      formatter.updateCurrency(next);
      typedIn = null;
      hasAskedAboutPrice = false;
      stored = { face: plain(face), total: plain(total) };
      showPercent();
    },
    currencyChanged: (next) => {
      currency = next;
      formatter.updateCurrency(next);
      follow();
    },
    errors,
    refusesSave: () => {
      const found = errors();
      const isPriceLeft = stored.total !== '' && typedIn === null;
      const isFaceChanged = plain(face) !== stored.face;
      if (Object.keys(found).length > 0 || !isPriceLeft || hasAskedAboutPrice) return found;
      if (!isFaceChanged && !hasMoneyMoved) return found;
      hasAskedAboutPrice = true;
      return {
        purchase_price: isFaceChanged
          ? 'The face value changed. Enter what you paid for the part you hold now, or save again to keep this amount.'
          : 'Money moved in or out of this account since the last save. Check the face value and what you paid, or save again to keep them.',
      };
    },
  };
}
