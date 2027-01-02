import { describe, expect, test } from 'bun:test';
import { storedAmountInput } from '@/lib/formatting/amount-input';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import {
  attachPriceFields,
  percentFromTotal,
  totalFromPercent,
  type PriceFields,
} from './SchedulePriceFields.client';

describe('price as total and as percent of face', () => {
  test('each gives the other', () => {
    expect(totalFromPercent('40000', '97', 'USD')).toBe('38800');
    expect(percentFromTotal('40000', '38800')).toBe('97');
    expect(totalFromPercent('30000', '100.125', 'USD')).toBe('30037.5');
    expect(percentFromTotal('30000000', '29750000.25')).toBe('99.1667');
    expect(totalFromPercent('1000', '33.3333', 'JPY')).toBe('333');
  });

  test('nothing follows from a missing or broken number', () => {
    expect(totalFromPercent('', '88', 'USD')).toBe('');
    expect(totalFromPercent('40000', '0', 'USD')).toBe('');
    expect(percentFromTotal('0', '38800')).toBe('');
  });
});

describe('price fields in the form', () => {
  useHappyDom(`
    <form>
      <input name="principal" /><input name="purchase_price" /><input name="price_percent" />
    </form>`);
  let price: PriceFields;
  const field = (name: string) =>
    document.querySelector('form')!.elements.namedItem(name) as HTMLInputElement;
  const type = (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new window.Event('input', { bubbles: true }));
  };

  function open(face: string, total: string) {
    const form = document.querySelector('form')!;
    storedAmountInput(field('principal'), 'USD').showStored(face, 'USD');
    storedAmountInput(field('purchase_price'), 'USD').showStored(total, 'USD');
    price = attachPriceFields(form)!;
    price.opened('USD');
  }

  test('a stored price opens with its percent, and typing one changes the other', () => {
    open('40000', '38800');
    expect(field('price_percent').value).toBe('97');
    type('price_percent', '90.5');
    expect(field('purchase_price').value).toBe('36,200');
    type('purchase_price', '40800');
    expect(field('price_percent').value).toBe('102');
  });

  test('a changed face value keeps the percent that was typed', () => {
    open('40000', '');
    type('price_percent', '97');
    type('principal', '7500');
    expect(field('purchase_price').value).toBe('7,275');
  });

  test('a changed face value asks once about a price that was left as it was', () => {
    open('40000', '38800');
    type('principal', '7500');
    expect(field('price_percent').value).toBe('517.3333');
    expect(price.refusesSave().purchase_price).toContain('the part you hold now');
    expect(price.refusesSave()).toEqual({});
  });

  test('money that moved asks once about a face value and price left as they were', () => {
    open('40000', '38800');
    price.opened('USD', true);
    expect(price.refusesSave().purchase_price).toStartWith('Money moved in or out');
    expect(price.refusesSave()).toEqual({});
    price.opened('USD', true);
    type('purchase_price', '6600');
    expect(price.refusesSave()).toEqual({});
  });

  test('wrong input is named on its own field', () => {
    open('', '');
    expect(price.errors()).toEqual({ principal: 'Enter the face value or amount placed.' });
    type('principal', '40000');
    type('price_percent', '0');
    expect(price.errors()).toEqual({
      price_percent: 'Enter a percent above 0 and below 1000, for example 98.5.',
    });
    type('price_percent', '');
    type('purchase_price', '0');
    expect(price.errors()).toEqual({
      purchase_price: 'Enter an amount above 0, with up to 2 decimals.',
    });
    type('purchase_price', '');
    expect(price.errors()).toEqual({});
  });
});
