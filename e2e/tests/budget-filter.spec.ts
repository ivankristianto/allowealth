import { test, expect } from './test.fixture';
import { TEST_AMOUNTS, generateTestId, createCategoryViaAPI, setBudgetViaAPI } from '../helpers';

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

test.describe('Budget card filter', () => {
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

    // The budget page only renders a card for a category that already has a budget.
    await setBudgetViaAPI(request, matchId, TEST_AMOUNTS.BUDGET_SMALL);
    await setBudgetViaAPI(request, otherId, TEST_AMOUNTS.BUDGET_SMALL);
  });

  for (const viewport of VIEWPORTS) {
    test(`a query shows only the matching card, clearing it shows all (${viewport.width}px)`, async ({
      page,
      budgetPage,
    }) => {
      await page.setViewportSize(viewport);
      await budgetPage.gotoBudget();

      const visibleCards = page.locator('[data-testid="budget-card"]:visible');
      const matchCard = page.locator(`[data-testid="budget-card"][data-category-id="${matchId}"]`);
      const otherCard = page.locator(`[data-testid="budget-card"][data-category-id="${otherId}"]`);

      await expect(matchCard).toBeVisible();
      await expect(otherCard).toBeVisible();
      const totalCards = await visibleCards.count();
      expect(totalCards).toBeGreaterThan(1);

      const filterInput = page.getByTestId('budget-filter-input');
      // Mixed case checks the filter ignores case
      await filterInput.fill(matchName.toUpperCase());

      await expect(visibleCards).toHaveCount(1);
      await expect(matchCard).toBeVisible();
      await expect(otherCard).toBeHidden();

      await filterInput.fill('');

      await expect(visibleCards).toHaveCount(totalCards);
      await expect(otherCard).toBeVisible();
    });
  }
});
