import { withKept } from '@/lib/calculators/chart-reading';
import { compareFacts, headlineDifference } from '@/lib/calculators/facts';
import {
  blankValues,
  isAsked,
  withQuestionOf,
  type CalculatorDefinition,
  type Evaluation,
  type ScenarioValues,
} from '@/lib/calculators/scenario';
import { loadStored, saveStored } from '@/lib/calculators/scenario-storage.client';
import {
  forgetStoredScenarios,
  storedScenarioKey,
} from '@/lib/calculators/stored-scenarios.client';
import type { CalculatorView } from '@/lib/calculators/view';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { getCurrentMonthISO } from '@/lib/utils/date';
import { bindAccountPicker } from './calculator-accounts.client';
import { bindChart, fillToneItems } from './calculator-chart.client';
import { bindFields } from './calculator-fields.client';

const ANNOUNCE_DELAY_MS = 600;
const MONTH_CHECK_MS = 60_000;

export function mountCalculator(definition: CalculatorDefinition, signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>(`[data-calculator="${definition.id}"]`);
  if (!root) return;
  const currencyName = root.dataset.currency ?? '';
  const currency: Currency = isValidCurrency(currencyName) ? currencyName : 'IDR';
  const currentMonth = () => getCurrentMonthISO(root.dataset.timeZone || undefined);
  const signIn = root.dataset.signIn ?? '';
  const storageKey = storedScenarioKey(signIn, currency, definition.id);
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('[data-calc-form]');
  const comparison = find('[data-calc-compare]');
  const keep = find<HTMLButtonElement>('[data-calc-keep]');
  const status = find('[data-calc-status]');
  const fields = bindFields(form, definition.fields, currency);
  const names = Object.keys(definition.fields);
  const charts = [...root.querySelectorAll<HTMLElement>('[data-calc-chart]')].map((figure) => ({
    id: figure.dataset.calcChart ?? '',
    ...bindChart(figure, currency, signal),
  }));
  const tables = [...root.querySelectorAll<HTMLElement>('[data-calc-table]')];

  forgetStoredScenarios({ except: signIn });
  const stored = loadStored(storageKey, definition);
  let isExample = stored.current === null;
  let current: ScenarioValues = stored.current ?? definition.example(currency);
  let kept = stored.kept;
  let thisMonth = currentMonth();
  let frame = 0;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;

  const announce = (message: string) => {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      status.textContent = message;
    }, ANNOUNCE_DELAY_MS);
  };

  const save = () => saveStored(storageKey, { current: isExample ? null : current, kept });

  const renderComparison = (view: CalculatorView, keptView: CalculatorView) => {
    const template = find<HTMLTemplateElement>('[data-calc-fact-template]');
    find('[data-calc-kept-scenario]').textContent = keptView.scenario;
    find('[data-calc-facts]').replaceChildren(
      ...compareFacts(view.comparison, keptView.comparison, currency).map((fact) => {
        const row = template.content.cloneNode(true) as DocumentFragment;
        row.querySelector('[data-calc-fact-label]')!.textContent = fact.label;
        for (const column of ['now', 'kept', 'difference'] as const) {
          row.querySelector(`[data-calc-fact="${column}"]`)!.textContent = fact[column] ?? 'None';
        }
        return row;
      })
    );
  };

  const renderTables = (view: CalculatorView | null) => {
    for (const table of tables) {
      const template = table.querySelector<HTMLTemplateElement>('[data-calc-row-template]')!;
      const rows = view?.tables[table.dataset.calcTable ?? ''] ?? [];
      table.querySelector('[data-calc-rows]')!.replaceChildren(
        ...rows.map((cells) => {
          const row = template.content.cloneNode(true) as DocumentFragment;
          [...row.firstElementChild!.children].forEach((cell, index) => {
            cell.textContent = cells[index] ?? '';
          });
          return row;
        })
      );
    }
  };

  const evaluateKept = (): CalculatorView | null => {
    const evaluation = kept && definition.evaluate(kept, currency, thisMonth);
    return evaluation?.state === 'ready' ? evaluation.view : null;
  };

  const renderView = (view: CalculatorView) => {
    const keptView = evaluateKept();
    const against = keptView && headlineDifference(view.comparison, keptView.comparison, currency);
    find('[data-calc-lead]').textContent = view.lead;
    find('[data-calc-figure]').textContent = view.figure;
    fillToneItems(find('[data-calc-split]'), find('[data-calc-split-template]'), [
      ...view.split,
      ...(against ? [{ tone: 'kept' as const, text: `${against} against the kept one.` }] : []),
    ]);
    find('[data-calc-note-strong]').textContent = view.note.strong ?? '';
    find('[data-calc-note]').textContent = view.note.text;
    find('[data-calc-summary]').textContent = view.details ?? '';
    for (const { id, draw, clear } of charts) {
      const chart = view.charts[id];
      if (chart) draw(withKept(chart, keptView?.charts[id]));
      else clear();
    }
    renderTables(view);
    comparison.hidden = !keptView;
    if (keptView) renderComparison(view, keptView);
  };

  const clearView = () => {
    for (const { clear } of charts) clear();
    renderTables(null);
    comparison.hidden = true;
    find('[data-calc-facts]').replaceChildren();
  };

  const render = (): Evaluation => {
    thisMonth = currentMonth();
    const evaluation = definition.evaluate(current, currency, thisMonth);
    const ready = evaluation.state === 'ready';
    root.dataset.state = evaluation.state;
    root.dataset.example = String(isExample);
    const errors = evaluation.state === 'invalid' ? evaluation.errors : {};
    for (const name of names) {
      fields[name]!.showError(errors[name] ?? null, errors);
      if (definition.fields[name]!.when) {
        find(`[data-calc-field="${name}"]`).hidden = !isAsked(definition, name, current);
      }
    }
    keep.disabled = !ready;
    keep.textContent = kept ? 'Stop comparing' : 'Keep to compare';
    if (ready) {
      renderView(evaluation.view);
    } else {
      find('[data-calc-lead]').textContent = evaluation.prompt;
      clearView();
    }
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
  };

  const readForm = () => {
    const values = Object.fromEntries(names.map((name) => [name, fields[name]!.read()]));
    isExample &&= names.every(
      (name) => definition.fields[name]!.kind === 'question' || values[name] === current[name]
    );
    current = values;
    save();
  };

  const show = (values: ScenarioValues, example: boolean) => {
    cancelAnimationFrame(frame);
    frame = 0;
    current = values;
    isExample = example;
    for (const name of names) fields[name]!.write(values[name] ?? '');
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
      show(withQuestionOf(definition, blankValues(definition), current), false);
      save();
      render();
      announce('Scenario cleared.');
      fields[names[0]!]!.focus();
    },
    { signal }
  );
  find('[data-calc-example]').addEventListener(
    'click',
    () => {
      show(withQuestionOf(definition, definition.example(currency), current), true);
      save();
      renderAndAnnounce();
    },
    { signal }
  );
  keep.addEventListener(
    'click',
    () => {
      kept = kept ? null : current;
      save();
      render();
      announce(kept ? 'Scenario kept. Change the numbers to compare.' : 'Comparison closed.');
    },
    { signal }
  );
  for (const picker of root.querySelectorAll<HTMLElement>('[data-calc-accounts]')) {
    const name = picker.closest<HTMLElement>('[data-calc-field]')?.dataset.calcField;
    if (!name) continue;
    const pick = (balance: string) => {
      fields[name]!.write(balance);
      isExample = false;
      readForm();
      renderAndAnnounce();
    };
    bindAccountPicker(picker, currency, pick, signal);
  }
  const followMonth = () => {
    if (currentMonth() !== thisMonth) render();
  };
  const monthTimer = setInterval(followMonth, MONTH_CHECK_MS);
  document.addEventListener('visibilitychange', followMonth, { signal });
  signal.addEventListener('abort', () => {
    clearInterval(monthTimer);
    cancelAnimationFrame(frame);
    clearTimeout(announceTimer);
  });

  show(current, isExample);
  render();
}
