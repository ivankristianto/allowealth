import { test, expect } from './test.fixture';
import { TEST_AMOUNTS, generateTestId, createCategoryViaAPI, setBudgetViaAPI } from '../helpers';

const VIEWPORTS = [
  { width: 320, height: 844 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

test.describe('Budget category filter', () => {
  let matchName: string;
  let matchId: string;
  let otherId: string;

  test.beforeAll(async ({ request }) => {
    const runId = generateTestId();
    matchName = `E2E Filter Match ${runId}`;
    const match = await createCategoryViaAPI(request, { name: matchName, type: 'expense' });
    const other = await createCategoryViaAPI(request, {
      name: `E2E Filter Other ${runId}`,
      type: 'expense',
    });
    matchId = match.id;
    otherId = other.id;

    // The budget page only renders a row for a category that already has a budget.
    await setBudgetViaAPI(request, matchId, TEST_AMOUNTS.BUDGET_SMALL);
    await setBudgetViaAPI(request, otherId, TEST_AMOUNTS.BUDGET_SMALL);
    for (const suffix of ['Third', 'Fourth']) {
      const { id } = await createCategoryViaAPI(request, {
        name: `E2E ${suffix} ${runId}`,
        type: 'expense',
      });
      await setBudgetViaAPI(request, id, TEST_AMOUNTS.BUDGET_SMALL);
    }
  });

  for (const viewport of VIEWPORTS) {
    test(`a query shows only the matching row, clearing it shows all (${viewport.width}px)`, async ({
      page,
      budgetPage,
    }) => {
      await page.setViewportSize(viewport);
      await budgetPage.gotoBudget();

      const visibleRows = page.locator('[data-testid="budget-table-row"]:visible');
      const matchRow = page.locator(
        `[data-testid="budget-table-row"][data-category-id="${matchId}"]`
      );
      const otherRow = page.locator(
        `[data-testid="budget-table-row"][data-category-id="${otherId}"]`
      );

      await expect(matchRow).toBeVisible();
      await expect(otherRow).toBeVisible();
      if (viewport.width <= 390) {
        const fold = await page
          .getByRole('navigation', { name: 'Mobile navigation' })
          .boundingBox();
        const fullRows = await visibleRows.evaluateAll(
          (rows, bottom) =>
            rows.filter((row) => {
              const bounds = row.getBoundingClientRect();
              return bounds.top >= 0 && bounds.bottom <= bottom;
            }).length,
          fold!.y
        );
        expect(fullRows).toBeGreaterThanOrEqual(viewport.width === 390 ? 4 : 3);
      }

      const totalRows = await visibleRows.count();
      expect(totalRows).toBeGreaterThan(1);

      const filterInput = page.getByTestId('budget-filter-input');
      // Mixed case checks the filter ignores case
      await filterInput.fill(matchName.toUpperCase());

      await expect(visibleRows).toHaveCount(1);
      await expect(matchRow).toBeVisible();
      await expect(otherRow).toBeHidden();

      await page.getByRole('button', { name: 'Clear category search' }).click();
      await expect(filterInput).toBeFocused();

      await expect(visibleRows).toHaveCount(totalRows);
      await expect(otherRow).toBeVisible();
    });
  }
});
