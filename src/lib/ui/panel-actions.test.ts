import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { panelActionBtn, panelActionGrid } from './action-button-classes';

const details = (name: string) =>
  readFileSync(`src/components/molecules/${name}RowDetails.astro`, 'utf8');

describe('panel action buttons', () => {
  test('grow with a two-line label and keep their icons on one line', () => {
    for (const name of ['h-auto', 'justify-start', 'py-2.5']) {
      expect(panelActionBtn.split(' ')).toContain(name);
    }
  });

  test('the account and transaction panels share one button and one grid', () => {
    for (const name of ['Account', 'Transaction']) {
      expect(details(name)).toContain('class={`${panelActionGrid} grid-cols-');
      expect(details(name)).toContain('panelActionBtn');
    }
    expect(panelActionGrid).toContain('@max-');
  });

  test('the history button is named Balance history and shows History', () => {
    expect(details('Account')).toMatch(/aria-label="Balance history"/);
    expect(details('Account')).toContain('>History</span>');
  });
});
