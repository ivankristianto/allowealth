import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { compileAstro } from '../../../tests/helpers/compile-astro';

const PARTIAL = 'src/components/partials/BudgetLedgerSummary';
const CARD = 'src/components/organisms/SpendingCard';

const textOf = (html: string, testId: string) =>
  html.match(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`))?.[1]?.trim();

describe('Monthly budget status', () => {
  const buildDir = mkdtempSync(join(process.cwd(), 'node_modules', '.budget-summary-'));
  let renderBudget: (budget: string, spent: string) => Promise<string>;
  let renderDashboard: (budget: string, spent: string, budgetedSpent?: string) => Promise<string>;

  beforeAll(async () => {
    await compileAstro(buildDir, [`${PARTIAL}.astro`, `${CARD}.astro`]);
    const { default: Summary } = await import(join(buildDir, `${PARTIAL}.js`));
    const { default: Card } = await import(join(buildDir, `${CARD}.js`));
    const container = await AstroContainer.create();
    renderBudget = (total_budget, total_spent) =>
      container.renderToString(Summary, {
        props: { budget: { total_budget, total_spent }, currency: 'IDR' },
      });
    renderDashboard = (budget, spent, budgetedSpent = spent) =>
      container.renderToString(Card, {
        props: {
          budget,
          spent,
          budgetedSpent,
          income: '0',
          currency: 'IDR',
          periodLabel: 'June 2026',
        },
      });
  });

  afterAll(() => rmSync(buildDir, { recursive: true, force: true }));

  const cases = [
    {
      spent: '79999',
      tone: 'accent',
      words: null,
      label: 'Left to spend',
      balance: 'Rp20.001',
      used: '79% used',
    },
    {
      spent: '80000',
      tone: 'warning',
      words: 'Near budget limit',
      label: 'Left to spend, near limit',
      balance: 'Rp20.000',
      used: '80% used',
    },
    {
      spent: '99999',
      tone: 'warning',
      words: 'Near budget limit',
      label: 'Left to spend, near limit',
      balance: 'Rp1',
      used: '99% used',
    },
    {
      spent: '100000',
      tone: 'warning',
      words: 'On budget',
      label: 'Left to spend',
      balance: 'Rp0',
      used: '100% used',
    },
    {
      spent: '100001',
      tone: 'danger',
      words: 'Overspent',
      label: 'Over budget by',
      balance: 'Rp1',
      used: '101% used',
    },
  ];

  for (const { spent, tone, words, label, balance, used } of cases) {
    it(`shows the budget status on both pages for 100000 with ${spent} spent`, async () => {
      const budgetPage = await renderBudget('100000', spent);
      expect(budgetPage.match(/<progress[^>]*class="([^"]*)"/)?.[1]).toContain(`text-${tone}`);
      for (const warning of ['Near budget limit', 'On budget', 'Overspent']) {
        expect(budgetPage.includes(warning)).toBe(warning === words);
      }

      const card = await renderDashboard('100000', spent);
      const isOver = tone === 'danger';
      expect(card).toContain(`>${label}</dt>`);
      expect(textOf(card, 'dashboard-budget-balance')).toBe(balance);
      expect(card).toContain(`>${used}</strong>`);
      expect(card).toContain(
        `aria-valuetext="${used}${isOver ? `, over budget by ${balance}` : ''}"`
      );
      expect(card.match(/dashboard-month-bar-spent ([\w-]+)/)?.[1]).toBe(
        isOver ? 'bg-ink-muted' : `bg-${tone}`
      );
      expect(card.includes('dashboard-month-bar-excess')).toBe(isOver);
    });
  }

  it('shows what was spent on the dashboard without a budget', async () => {
    const card = await renderDashboard('0', '45000', '0');
    expect(card).toContain('>Spent so far</dt>');
    expect(textOf(card, 'dashboard-budget-balance')).toBe('Rp45.000');
    expect(card).toContain('No budget set');
    expect(card).not.toContain('role="progressbar"');
    expect(card).not.toContain('% used');
  });

  it('lists spending outside every budget on the dashboard', async () => {
    const card = await renderDashboard('100000', '60000', '50000');
    expect(textOf(card, 'dashboard-budget-balance')).toBe('Rp50.000');
    expect(card).toContain('>50% used</strong>');
    expect(textOf(card, 'dashboard-total-spent')).toBe('Rp60.000');
    expect(textOf(card, 'dashboard-unbudgeted-spent')).toBe('Rp10.000');
    expect(textOf(card, 'dashboard-net-cash-flow')).toBe('-Rp60.000');
  });

  it('shows no status without a budget', async () => {
    const html = await renderBudget('0', '0');
    expect(html).toContain('No allocation');
    expect(html).not.toContain('<progress');
    expect(html).not.toContain('Near budget limit');
  });
});
