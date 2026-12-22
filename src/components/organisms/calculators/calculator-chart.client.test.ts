import { describe, expect, test } from 'bun:test';
import { readChart, withKept } from '@/lib/calculators/chart-reading';
import { compoundCalculator } from '@/lib/calculators/compound-calculator';
import type { CalculatorDefinition, ScenarioValues } from '@/lib/calculators/scenario';
import { formatMoneyString } from '@/lib/fire/format';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { fillChartTable } from './calculator-chart.client';

const dom = useHappyDom('<table><thead><tr></tr></thead><tbody></tbody></table>');

const CALCULATORS: { definition: CalculatorDefinition; change: ScenarioValues }[] = [
  { definition: compoundCalculator, change: { rate: '8', months: '30' } },
];

function viewOf(definition: CalculatorDefinition, values: ScenarioValues) {
  const evaluation = definition.evaluate(values, 'USD');
  if (evaluation.state !== 'ready') throw new Error(`${definition.id} has no answer`);
  return evaluation.view;
}

for (const { definition, change } of CALCULATORS) {
  describe(`${definition.id} chart tables`, () => {
    for (const { id } of definition.charts) {
      test(`${id} lists every drawn amount, the kept scenario included`, () => {
        const example = definition.example('USD');
        const now = viewOf(definition, { ...example, ...change }).charts[id]!;
        const kept = viewOf(definition, example).charts[id]!;
        const drawn = withKept(now, kept);
        const table = dom.window().document.querySelector('table') as unknown as HTMLTableElement;
        fillChartTable(table, readChart(drawn, 'USD'));

        const headings = [...table.querySelectorAll('thead th')].map((cell) => cell.textContent);
        const rows = [...table.querySelectorAll('tbody tr')].map((row) =>
          [...row.children].map((cell) => cell.textContent)
        );
        expect(rows).toHaveLength(drawn.elapsedMonths.length);
        const columns = [...drawn.series, ...(drawn.total ? [drawn.total] : [])];
        expect(headings).toHaveLength(columns.length + 1);
        if (kept.lineWhenKept) expect(headings).toContain('Kept');
        for (const { label, amounts } of columns) {
          expect(rows.map((row) => row[headings.indexOf(label)])).toEqual(
            amounts.map((amount) => (amount === null ? 'None' : formatMoneyString(amount, 'USD')))
          );
        }
      });
    }
  });
}
