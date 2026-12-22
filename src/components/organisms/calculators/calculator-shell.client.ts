import { factDifference, factText } from '@/lib/calculators/facts';
import {
  blankScenario,
  CURRENCY_PARAM,
  evaluateScenario,
  isAsked,
  readScenario,
  withQuestionOf,
  writeScenario,
  type CalculatorDefinition,
  type Evaluation,
  type Scenario,
} from '@/lib/calculators/scenario';
import { loadStored, saveStored } from '@/lib/calculators/scenario-storage.client';
import { parseCalculatorTab, writeCalculatorTab } from '@/lib/calculators/tabs';
import type { CalculatorView } from '@/lib/calculators/view';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { bindAccountPicker } from './calculator-accounts.client';
import { bindChart, fillToneItems, withKeptLine } from './calculator-chart.client';
import { bindFields } from './calculator-fields.client';

export const CALCULATOR_SHOWN = 'calculator-shown';

const SAVE_DELAY_MS = 400;
const ANNOUNCE_DELAY_MS = 600;

function restore(
  definition: CalculatorDefinition,
  stored: Scenario | null,
  currency: Currency
): Scenario | null {
  const params = new URLSearchParams(window.location.search);
  const otherCurrency = (params.get(CURRENCY_PARAM) ?? currency) !== currency;
  const forThisTab = parseCalculatorTab(params.get('tab')) === definition.id;
  const linked = otherCurrency || !forThisTab ? null : readScenario(params, definition);
  if (!linked) return stored;
  const values = { ...linked.values };
  for (const name of linked.fromAccount) {
    if (stored?.fromAccount.includes(name)) values[name] = stored.values[name] ?? '';
  }
  return { ...linked, values };
}

export function mountCalculator(definition: CalculatorDefinition, signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>(`[data-calculator="${definition.id}"]`);
  if (!root) return;
  const currencyName = root.dataset.currency ?? '';
  const currency: Currency = isValidCurrency(currencyName) ? currencyName : 'IDR';
  const thisMonth = root.dataset.thisMonth ?? '';
  const scope = `${root.dataset.storageScope}:${currency}`;
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('[data-calc-form]');
  const compare = find('[data-calc-compare]');
  const keep = find<HTMLButtonElement>('[data-calc-keep]');
  const status = find('[data-calc-status]');
  const fields = bindFields(form, definition.fields, currency);
  const names = Object.keys(definition.fields);
  const charts = [...root.querySelectorAll<HTMLElement>('[data-calc-chart]')].map((figure) => ({
    id: figure.dataset.calcChart,
    ...bindChart(figure, currency, signal),
  }));

  const stored = loadStored(scope, definition);
  const restored = restore(definition, stored.current, currency);
  let isExample = restored === null;
  let current: Scenario = restored ?? { values: definition.example(currency), fromAccount: [] };
  let kept = stored.kept;
  let frame = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;

  const announce = (message: string) => {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      status.textContent = message;
    }, ANNOUNCE_DELAY_MS);
  };

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    saveStored(scope, definition, { current: isExample ? null : current, kept });
    if (root.closest('[hidden]')) return;
    const url = new URL(window.location.href);
    const params = new URLSearchParams();
    writeCalculatorTab(params, definition.id);
    if (!isExample) writeScenario(params, definition, current, currency);
    url.search = params.toString();
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url);
    }
  };
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  };

  const renderFacts = (view: CalculatorView, keptView: CalculatorView) => {
    const template = find<HTMLTemplateElement>('[data-calc-fact-template]');
    find('[data-calc-kept-scenario]').textContent = keptView.scenario;
    find('[data-calc-facts]').replaceChildren(
      ...view.facts.map((now) => {
        const fact = template.content.cloneNode(true) as DocumentFragment;
        const other = keptView.facts.find((one) => one.label === now.label);
        const set = (key: string, text: string) => {
          fact.querySelector(`[data-calc-fact="${key}"]`)!.textContent = text;
        };
        fact.querySelector('[data-calc-fact-label]')!.textContent = now.label;
        set('now', factText(now, currency));
        set('kept', other ? factText(other, currency) : 'n/a');
        set('difference', factDifference(now, other, currency) ?? 'n/a');
        return fact;
      })
    );
  };

  const renderRows = ({ table }: CalculatorView) => {
    const template = find<HTMLTemplateElement>('[data-calc-row-template]');
    find('[data-calc-rows]').replaceChildren(
      ...table.rows.map((cells) => {
        const row = template.content.cloneNode(true) as DocumentFragment;
        [...row.firstElementChild!.children].forEach((cell, index) => {
          cell.textContent = cells[index] ?? '';
        });
        return row;
      })
    );
  };

  const evaluateKept = (): CalculatorView | null => {
    const evaluation = kept && evaluateScenario(definition, kept, currency, thisMonth);
    return evaluation?.state === 'ready' ? evaluation.view : null;
  };

  const renderView = (view: CalculatorView) => {
    const keptView = evaluateKept();
    find('[data-calc-lead]').textContent = view.lead;
    find('[data-calc-figure]').textContent = view.figure;
    const [headline] = view.facts;
    const keptHeadline = keptView?.facts.find(({ label }) => label === headline?.label);
    const against = headline ? factDifference(headline, keptHeadline, currency) : null;
    fillToneItems(find('[data-calc-split]'), find('[data-calc-split-template]'), [
      ...view.split,
      ...(against ? [{ tone: 'kept' as const, text: `${against} against the kept one.` }] : []),
    ]);
    find('[data-calc-note-strong]').textContent = view.note.strong ?? '';
    find('[data-calc-note]').textContent = view.note.text;
    for (const drawer of charts) {
      const chart = view.charts.find(({ id }) => id === drawer.id);
      const keptChart = keptView?.charts.find(({ id }) => id === drawer.id);
      if (chart) drawer.draw(withKeptLine(chart, keptChart), chart.startAt);
    }
    renderRows(view);
    compare.hidden = !keptView;
    if (keptView) renderFacts(view, keptView);
  };

  const render = (): Evaluation => {
    const evaluation = evaluateScenario(definition, current, currency, thisMonth);
    const ready = evaluation.state === 'ready';
    root.dataset.state = evaluation.state;
    root.dataset.example = String(isExample);
    for (const region of root.querySelectorAll('[data-calc-charts], [data-calc-details]')) {
      region.toggleAttribute('inert', !ready);
    }
    for (const name of names) {
      const errors = evaluation.state === 'invalid' ? evaluation.errors : {};
      fields[name]!.showError(errors[name] ?? null);
      if (definition.fields[name]!.when) {
        find(`[data-calc-field="${name}"]`).hidden = !isAsked(definition, name, current.values);
      }
      const note = root.querySelector<HTMLElement>(
        `[data-calc-field="${name}"] [data-calc-accounts-note]`
      );
      if (note) note.hidden = !current.fromAccount.includes(name);
    }
    keep.textContent = kept ? 'Stop comparing' : 'Keep to compare';
    if (ready) renderView(evaluation.view);
    else find('[data-calc-lead]').textContent = evaluation.prompt;
    return evaluation;
  };

  const renderAndAnnounce = () => {
    const evaluation = render();
    announce(
      evaluation.state === 'ready'
        ? [
            `${evaluation.view.lead} ${evaluation.view.figure}.`,
            ...evaluation.view.split.map(({ text }) => text),
          ].join(' ')
        : evaluation.prompt
    );
    saveSoon();
  };

  const readForm = () => {
    const values = Object.fromEntries(names.map((name) => [name, fields[name]!.read()]));
    isExample &&= names.every(
      (name) =>
        definition.fields[name]!.kind === 'question' || values[name] === current.values[name]
    );
    current = {
      values,
      fromAccount: current.fromAccount.filter((name) => values[name] !== ''),
    };
  };

  const show = (next: Scenario, example: boolean) => {
    cancelAnimationFrame(frame);
    frame = 0;
    current = next;
    isExample = example;
    for (const name of names) fields[name]!.write(next.values[name] ?? '');
  };

  form.addEventListener(
    'input',
    () => {
      readForm();
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        renderAndAnnounce();
      });
    },
    { signal }
  );
  form.addEventListener('submit', (event) => event.preventDefault(), { signal });
  form.addEventListener(
    'reset',
    (event) => {
      event.preventDefault();
      kept = null;
      const blank = blankScenario(definition);
      show({ ...blank, values: withQuestionOf(definition, blank.values, current.values) }, false);
      for (const drawer of charts) drawer.draw({ points: [], series: [] }, 'last');
      find('[data-calc-rows]').replaceChildren();
      compare.hidden = true;
      render();
      save();
      announce('Scenario cleared.');
      fields[names[0]!]!.focus();
    },
    { signal }
  );
  find('[data-calc-example]').addEventListener(
    'click',
    () => {
      const values = withQuestionOf(definition, definition.example(currency), current.values);
      show({ values, fromAccount: [] }, true);
      renderAndAnnounce();
      save();
    },
    { signal }
  );
  keep.addEventListener(
    'click',
    () => {
      kept = kept ? null : current;
      render();
      save();
      announce(kept ? 'Scenario kept. Change the numbers to compare.' : 'Comparison closed.');
    },
    { signal }
  );
  for (const picker of root.querySelectorAll<HTMLElement>('[data-calc-accounts]')) {
    const name = picker.closest<HTMLElement>('[data-calc-field]')?.dataset.calcField;
    if (!name) continue;
    const pick = (balance: string) => {
      fields[name]!.write(balance);
      readForm();
      isExample = false;
      current = { ...current, fromAccount: [...new Set([...current.fromAccount, name])] };
      renderAndAnnounce();
    };
    bindAccountPicker(picker, currency, pick, signal);
  }
  document.addEventListener(
    CALCULATOR_SHOWN,
    (event) => {
      if ((event as CustomEvent<string>).detail === definition.id) save();
    },
    { signal }
  );
  const saveNow = () => {
    if (saveTimer !== undefined) save();
  };
  window.addEventListener('pagehide', saveNow, { signal });
  document.addEventListener('astro:before-preparation', saveNow, { signal });
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    clearTimeout(saveTimer);
    clearTimeout(announceTimer);
  });

  show(current, isExample);
  render();
  save();
}
