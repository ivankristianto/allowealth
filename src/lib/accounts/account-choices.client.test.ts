import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { applyAccountChoices, fillFromChoices } from './account-choices.client';

const fresh = `
  <option value="bank" data-entry-types="expense income" data-currency="IDR" data-liquid="true">Bank</option>
  <option value="new-wallet" data-entry-types="expense income" data-currency="IDR" data-liquid="true">New wallet</option>
  <option value="card" data-entry-types="expense" data-currency="IDR" data-liquid="false">Card</option>`;

describe('account choices', () => {
  let testWindow: Window;
  let doc: Document;

  beforeEach(() => {
    testWindow = new Window({ url: 'http://localhost/' });
    doc = testWindow.document as unknown as Document;
    doc.body.innerHTML = `
      <template id="choices" data-entry-account-choices>
        <option value="bank" data-liquid="true">Bank</option>
        <option value="closed" data-liquid="true">Closed</option>
      </template>
      <select id="to" data-entry-account-template="choices">
        <option value="">Select account</option>
        <option value="closed">Closed</option>
      </select>
      <select data-card-bill-from>
        <option value="bank">Bank</option>
        <option value="closed" selected>Closed</option>
      </select>`;
  });

  afterEach(() => testWindow.close());

  test('replaces every account template and the Pay from list, keeping a choice still listed', () => {
    const payFrom = doc.querySelector('[data-card-bill-from]') as HTMLSelectElement;
    payFrom.value = 'bank';
    applyAccountChoices(doc, fresh);
    const template = doc.getElementById('choices') as HTMLTemplateElement;
    expect(Array.from(template.content.querySelectorAll('option'), (o) => o.value)).toEqual([
      'bank',
      'new-wallet',
      'card',
    ]);
    expect(Array.from(payFrom.options, (o) => o.value)).toEqual(['bank', 'new-wallet']);
    expect(payFrom.value).toBe('bank');
  });

  test('refills a select from its template and drops a choice that is gone', () => {
    applyAccountChoices(doc, fresh);
    const to = doc.getElementById('to') as HTMLSelectElement;
    to.value = 'closed';
    fillFromChoices(to, true);
    expect(Array.from(to.options, (o) => o.value)).toEqual(['', 'bank', 'new-wallet', 'card']);
    expect(to.value).toBe('');
  });
});
