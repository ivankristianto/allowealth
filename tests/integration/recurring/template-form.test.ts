import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import {
  recurringScheduleFields,
  type SavedRecurring,
} from '@/components/organisms/recurring-schedule-fields.client';
import { compileAstro } from '../../helpers/compile-astro';

const FORM = 'src/components/organisms/RecurringTemplateForm';
const realOption = Object.getOwnPropertyDescriptor(globalThis, 'Option');
let buildDir: string;
let html: string;
let form: HTMLFormElement;
let schedule: ReturnType<typeof recurringScheduleFields>;

const SAVED: SavedRecurring = {
  frequency: 'monthly',
  interval_count: 1,
  day_of_month: 9,
  start_date: '2030-11-01',
  end_date: null,
  total_occurrences: null,
  starting_occurrence_number: 1,
  status: 'active',
  is_installment: false,
  installment_label: null,
  history: {
    doneOrSkippedNumbers: [1, 2],
    lastDoneOrSkippedDate: '2030-12-09',
    openWithOverdue: [
      { number: 3, dueDate: '2031-01-09' },
      { number: 4, dueDate: '2031-02-09' },
    ],
  },
};

beforeAll(async () => {
  setSystemTime(new Date('2031-01-05T12:00:00Z'));
  buildDir = await mkdtemp(resolve('node_modules/.recurring-form-test-'));
  await compileAstro(buildDir, [`${FORM}.astro`], {});
  const { default: Form } = await import(join(buildDir, `${FORM}.js`));
  const container = await AstroContainer.create();
  html = await container.renderToString(Form, { props: { categories: [], accounts: [] } });
});

afterAll(async () => {
  setSystemTime();
  if (realOption) Object.defineProperty(globalThis, 'Option', realOption);
  else Reflect.deleteProperty(globalThis, 'Option');
  await rm(buildDir, { recursive: true, force: true });
});

beforeEach(() => {
  const window = new Window();
  window.document.body.innerHTML = html;
  const { document } = window as unknown as { document: Document };
  const Option = function (text: string, value: string) {
    return Object.assign(document.createElement('option'), { text, value });
  };
  Object.defineProperty(globalThis, 'Option', { value: Option, configurable: true });
  form = document.querySelector<HTMLFormElement>('#recurring-template-form')!;
  schedule = recurringScheduleFields(form);
});

const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
const choose = (name: string, value: string) => {
  field(name).value = value;
  field(name).dispatchEvent(
    new (form.ownerDocument.defaultView as unknown as Window).Event('input', {
      bubbles: true,
    }) as unknown as Event
  );
  schedule.sync();
};
const open = (change: Partial<SavedRecurring> = {}) => {
  schedule.start({ ...SAVED, ...change });
  schedule.sync();
};

describe('the schedule part of the recurring form', () => {
  test('keeps an unusual rhythm as its own choice', () => {
    open({
      interval_count: 28,
      history: {
        doneOrSkippedNumbers: [1],
        lastDoneOrSkippedDate: '2030-11-09',
        openWithOverdue: [],
      },
    });
    expect((field('repeats') as unknown as HTMLSelectElement).selectedOptions[0]!.text).toBe(
      'every 28 months'
    );
    expect(schedule.payload()).toMatchObject({ frequency: 'monthly', interval_count: 28 });
    expect(schedule.needsConfirmation()).toBe(false);
  });

  test('a new day leaves the rhythm alone and sends no start date', () => {
    open();
    choose('day_of_month', '28');
    expect(schedule.paymentsText()).toBe('Next: 28 January 2031. Keeps going until you stop it.');
    expect(schedule.payload()).toMatchObject({ day_of_month: 28, interval_count: 1 });
    expect(schedule.payload()).not.toHaveProperty('start_date');
  });

  test('a new rhythm counts from the open payment', () => {
    open();
    choose('repeats', 'monthly-3');
    expect(schedule.rhythmText()).toBe('on the 9th, every 3 months');
    expect(schedule.paymentsText()).toStartWith('Next: 9 January 2031.');
  });

  test('a bill with a count but no installment mark keeps both as they are', () => {
    open({ total_occurrences: 12 });
    expect(field('next_number').value).toBe('3');
    expect(schedule.payload()).toMatchObject({ total_occurrences: 12, is_installment: false });
    expect(schedule.payload()).not.toHaveProperty('installment_label');
    expect(schedule.payload()).not.toHaveProperty('starting_occurrence_number');
  });

  test('a new number moves the starting number by the same amount', () => {
    open({ total_occurrences: 36, is_installment: true });
    choose('next_number', '31');
    expect(schedule.paymentsText()).toBe(
      'Next: 9 January 2031. Last: 9 June 2031. 6 payments to go.'
    );
    expect(schedule.payload()).toMatchObject({ starting_occurrence_number: 29 });
    choose('next_number', '2');
    expect(schedule.errors().next_number).toStartWith('Enter 3 or more.');
  });

  test('asks to settle an overdue payment before its month can change', () => {
    open({
      history: {
        doneOrSkippedNumbers: [1],
        lastDoneOrSkippedDate: '2030-11-09',
        openWithOverdue: [
          { number: 2, dueDate: '2030-12-09' },
          { number: 3, dueDate: '2031-01-09' },
        ],
      },
    });
    choose('start_month', '2031-03');
    const refusal =
      'You can change this once the payment of 9 December 2030 is confirmed or skipped.';
    expect(schedule.errors().start_month).toBe(refusal);
    expect(schedule.paymentsText()).toBe(refusal);
    choose('start_month', '2031-01');
    expect(schedule.errors()).toEqual({});
  });

  test('a recorded transaction starts with the payment after it', () => {
    schedule.start(null, { day: 20, month: '2031-01' });
    schedule.sync();
    expect(schedule.paymentsText()).toStartWith('Next: 20 February 2031.');
  });

  test('keeps the month chosen for a new bill after the day changes', () => {
    schedule.start(null);
    choose('day_of_month', '2');
    choose('start_month', '2031-03');
    choose('day_of_month', '9');
    choose('start_month', '2031-02');
    expect(field('start_month').value).toBe('2031-02');
    expect(schedule.paymentsText()).toStartWith('Next: 9 February 2031.');
  });

  test('a new bill whose day has passed starts next month', () => {
    schedule.start(null);
    choose('day_of_month', '2');
    expect(schedule.paymentsText()).toStartWith('Next: 2 February 2031.');
    choose('start_month', '2030-11');
    expect(schedule.paymentsText()).toStartWith('3 payments are already due');
  });
});
