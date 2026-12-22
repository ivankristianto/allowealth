import { describe, expect, test } from 'bun:test';
import { readChart, withKept } from '@/lib/calculators/chart-reading';
import { compoundCalculator } from '@/lib/calculators/compound-calculator';
import { loanCalculator } from '@/lib/calculators/loan-calculator';
import { savingsCalculator } from '@/lib/calculators/savings-calculator';
import type { CalculatorDefinition, ScenarioValues } from '@/lib/calculators/scenario';
import { formatMoneyString } from '@/lib/fire/format';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { fillChartTable } from './calculator-chart.client';
import { placeGoalLabels } from './calculator-goal.client';

const dom = useHappyDom('<table><thead><tr></tr></thead><tbody></tbody></table>');

const CALCULATORS: { definition: CalculatorDefinition; change: ScenarioValues }[] = [
  { definition: compoundCalculator, change: { rate: '8', months: '30' } },
  { definition: loanCalculator, change: { extra: '400', months: '42', changes: '12:8' } },
  { definition: savingsCalculator, change: { rate: '8', months: '30' } },
];

function viewOf(definition: CalculatorDefinition, values: ScenarioValues) {
  const evaluation = definition.evaluate(values, 'USD', '2026-12');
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
        const { goal } = drawn;
        const columns = [
          ...drawn.series,
          ...(drawn.total ? [drawn.total] : []),
          ...(goal ? [{ ...goal, amounts: drawn.elapsedMonths.map(() => goal.amount) }] : []),
        ];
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

describe('labels on the goal line', () => {
  const area = { left: 40, right: 340 };

  test('the month sits over its mark and stays inside the chart', () => {
    expect(placeGoalLabels(area, 140, { x: 325, width: 60 })).toEqual({
      target: { left: 40, width: 140 },
      reached: { left: 280, width: 60 },
    });
  });

  test('the target moves to the end when the mark is near the start', () => {
    expect(placeGoalLabels(area, 140, { x: 80, width: 60 })).toEqual({
      target: { left: 200, width: 140 },
      reached: { left: 50, width: 60 },
    });
  });

  test('the target wins when both do not fit', () => {
    expect(placeGoalLabels(area, 200, { x: 190, width: 60 })).toEqual({
      target: { left: 40, width: 200 },
      reached: null,
    });
  });
});
