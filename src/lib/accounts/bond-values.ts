import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type { AccountSchedule, ScheduleHolding } from '@/lib/contracts/schedule';
import { formatExactCurrency } from '@/lib/formatting/currency';
import { showsAsZero } from '@/lib/formatting/currency-core';
import type { AccountType } from '@/lib/types/account';
import { MINUS_SIGN } from '@/lib/utils/transaction-row';

export type BondTerms = Pick<
  AccountSchedule,
  'instrument_group' | 'principal' | 'purchase_price' | 'maturity_date' | 'disposed_on'
> & {
  money_moved_since: boolean;
};

export interface BondLine {
  key: 'face' | 'paid' | 'against-paid' | 'to-the-end';
  label: string;
  value: string | null;
  note: string;
  isGain: boolean;
}

export interface BondValuesView {
  faceLabel: string | null;
  priceNow: string | null;
  lines: BondLine[];
  notice: string | null;
}

const MONTH_YEAR = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthYear = (date: string) => MONTH_YEAR.format(new Date(`${date}T00:00:00Z`));

export function hasFaceValue(
  type: AccountType,
  instrumentGroup: AccountSchedule['instrument_group'] | null
): boolean {
  if (type === 'time_deposit') return false;
  return type === 'bond' || (instrumentGroup !== null && instrumentGroup !== 'time_deposit');
}

export function faceValueFields(
  type: AccountType,
  terms: BondTerms | undefined
): { face_value: string | null; purchase_price: string | null } {
  const shown = terms && hasFaceValue(type, terms.instrument_group) ? terms : undefined;
  return {
    face_value: shown?.principal ?? null,
    purchase_price: shown?.purchase_price ?? null,
  };
}

export function percentOf(part: Decimal.Value, whole: Decimal.Value, decimals: number): string {
  return `${new Decimal(part).div(whole).times(100).toDecimalPlaces(decimals).toString()}%`;
}

function signed(amount: Decimal, currency: Currency): string {
  const digits = formatExactCurrency(amount.abs().toString(), currency);
  if (amount.isZero() || showsAsZero(digits)) return digits;
  return `${amount.isNegative() ? MINUS_SIGN : '+'}${digits}`;
}

function signedPercent(change: Decimal, base: Decimal): string {
  const percent = change.div(base).times(100).toDecimalPlaces(1);
  const sign = percent.isZero() ? '' : percent.isNegative() ? MINUS_SIGN : '+';
  return `${sign}${percent.abs().toFixed(1)}%`;
}

export function bondValues(
  terms: BondTerms,
  account: { balance: string; currency: Currency },
  todayIso: string
): BondValuesView {
  const { currency } = account;
  const money = (amount: Decimal) => formatExactCurrency(amount.toString(), currency);
  const face = new Decimal(terms.principal);
  const paid = terms.purchase_price === null ? null : new Decimal(terms.purchase_price);
  const value = new Decimal(account.balance);
  const { disposed_on: sold, maturity_date: matures } = terms;
  const isSold = sold !== null && sold <= todayIso && (matures === null || sold < matures);
  const hasMatured = matures !== null && matures <= todayIso;
  const isHeld = !isSold && !hasMatured;
  const isValued = isHeld && value.greaterThan(0);

  const faceNote = isSold
    ? `Sold in ${monthYear(sold)}`
    : hasMatured
      ? `Matured in ${monthYear(matures)}`
      : matures
        ? `You get this back in ${monthYear(matures)}`
        : '';
  const lines: BondLine[] = [
    { key: 'face', label: 'Face value', value: money(face), note: faceNote, isGain: false },
    {
      key: 'paid',
      label: 'You paid',
      value: paid && money(paid),
      note: paid ? `${percentOf(paid, face, 2)} of face` : '',
      isGain: false,
    },
  ];
  if (paid && isHeld && !terms.money_moved_since) {
    if (isValued) {
      const change = value.minus(paid);
      lines.push({
        key: 'against-paid',
        label: 'Value against what you paid',
        value: signed(change, currency),
        note: `${signedPercent(change, paid)}, without coupons`,
        isGain: change.greaterThan(0),
      });
    }
    if (matures) {
      const change = face.minus(paid);
      lines.push({
        key: 'to-the-end',
        label: 'If you keep it to the end',
        value: signed(change, currency),
        note: 'Face value minus what you paid',
        isGain: change.greaterThan(0),
      });
    }
  }
  return {
    faceLabel: isHeld && !face.equals(value) ? `Face ${money(face)}` : null,
    priceNow: isValued ? `${percentOf(value, face, 1)} of face` : null,
    lines,
    notice:
      paid && isHeld && terms.money_moved_since
        ? 'Money moved in or out of this account after you saved these details. Check the face value and what you paid, then save them again to see the difference.'
        : null,
  };
}

export interface HoldingValueFact {
  key: 'face' | 'paid' | 'rate' | 'income-on-price';
  label: string;
  value: string;
  note: string;
}

export function holdingValueFacts(holding: ScheduleHolding): HoldingValueFact[] {
  const isDeposit = holding.instrument_group === 'time_deposit';
  const { principal, purchase_price: paid, currency, coupon_rate_pct: rate } = holding;
  const facts: HoldingValueFact[] = [
    {
      key: 'face',
      label: isDeposit ? 'Amount placed' : 'Face value',
      value: formatExactCurrency(principal, currency),
      note: '',
    },
  ];
  if (paid && !isDeposit) {
    facts.push({
      key: 'paid',
      label: 'You paid',
      value: formatExactCurrency(paid, currency),
      note: `${percentOf(paid, principal, 2)} of face`,
    });
  }
  if (rate)
    facts.push({
      key: 'rate',
      label: isDeposit ? 'Interest rate' : 'Coupon rate',
      value: `${rate}%`,
      note: isDeposit || holding.frequency === 'at_maturity' ? 'a year, counted by days' : 'a year',
    });
  if (holding.income_on_price_pct) {
    facts.push({
      key: 'income-on-price',
      label: 'Income on what you paid',
      value: `${holding.income_on_price_pct}%`,
      note:
        holding.frequency === 'manual'
          ? 'a year, from the amounts you entered'
          : 'a year, as it lands in the bank',
    });
  }
  return facts;
}
