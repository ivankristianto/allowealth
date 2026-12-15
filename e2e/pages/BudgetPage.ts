import { expect, type Locator } from '@playwright/test';
import { BasePage } from './BasePage';

export class BudgetPage extends BasePage {
  /**
   * Navigate to the budget page.
   */
  async gotoBudget(): Promise<void> {
    await this.navigateTo('/budget');
  }

  /**
   * Get the budget row locator for a specific category.
   * @param categoryId - The category ID to locate
   * @returns Locator for the budget row element
   */
  private getBudgetRow(categoryId: string): Locator {
    return this.page.locator(`[data-testid="budget-table-row"][data-category-id="${categoryId}"]`);
  }

  /**
   * Get the spent amount element locator for a specific category.
   * @param categoryId - The category ID to locate
   * @returns Locator for the spent amount element
   */
  private getSpentElement(categoryId: string): Locator {
    return this.getBudgetRow(categoryId).locator('[data-testid="budget-spent"]');
  }

  /**
   * Get the percentage element locator for a specific category.
   * @param categoryId - The category ID to locate
   * @returns Locator for the percentage element
   */
  private getPercentageElement(categoryId: string): Locator {
    return this.getBudgetRow(categoryId).locator('[data-testid="budget-percentage"]');
  }

  /**
   * Get the budget amount element locator for a specific category.
   * @param categoryId - The category ID to locate
   * @returns Locator for the budget amount element
   */
  private getBudgetAmountElement(categoryId: string): Locator {
    return this.getBudgetRow(categoryId).locator('[data-testid="budget-amount"]');
  }

  /**
   * Set a budget amount for a specific category using inline editing.
   * @param categoryId - The category ID to set budget for
   * @param amount - The budget amount to set
   */
  async setBudget(categoryId: string, amount: number): Promise<void> {
    const budgetEditButton = this.getBudgetRow(categoryId)
      .locator('[data-testid="budget-table-edit-btn"]:visible')
      .first();
    await expect(budgetEditButton).toBeVisible();

    // Close any open period dropdown on mobile to prevent click interception.
    await this.page.keyboard.press('Escape');
    const openPeriodOption = this.page.locator('[data-period-option]:visible').first();
    if ((await openPeriodOption.count()) > 0) {
      await this.page.keyboard.press('Escape');
    }

    await budgetEditButton.evaluate((element) => {
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
    });

    await budgetEditButton.click();

    // Wait for input to appear
    const input = this.page.locator('[data-inline-edit-input]');
    await expect(input).toBeVisible({ timeout: 10000 });

    // Clear and fill the amount
    await input.clear();
    await input.fill(amount.toString());

    // Click Save
    const saveBtn = this.page.locator('[data-inline-edit-save]');
    await saveBtn.click();

    // Wait for the page to refresh (inline edit disappears)
    await expect(input).toBeHidden({ timeout: 10000 });
    // Wait for the server-rendered table before issuing another edit.
    await expect(this.page.locator('[data-island-region="table"]')).not.toHaveAttribute(
      'aria-busy',
      'true',
      { timeout: 10000 }
    );
    await this.waitForPageLoad();
  }

  /**
   * Assert that the spent amount for a category matches expected value.
   * @param categoryId - The category ID to check
   * @param amount - Expected spent amount
   */
  async expectCategorySpent(categoryId: string, amount: number): Promise<void> {
    const spent = this.getSpentElement(categoryId);
    await expect(spent).toContainText(this.formatCurrency(amount).replace(/,00$|\.00$/, ''));
  }

  /**
   * Assert that the budget percentage for a category matches expected value.
   * @param categoryId - The category ID to check
   * @param percentage - Expected percentage value
   */
  async expectCategoryPercentage(categoryId: string, percentage: number): Promise<void> {
    const percentageElement = this.getPercentageElement(categoryId);
    await expect(percentageElement).toContainText(`${percentage}%`);
  }

  /**
   * Assert that a budget has been set for a category.
   * @param categoryId - The category ID to check
   * @param amount - Expected budget amount
   */
  async expectBudgetSet(categoryId: string, amount: number): Promise<void> {
    const budgetAmount = this.getBudgetAmountElement(categoryId);
    await expect(budgetAmount).toContainText(this.formatCurrency(amount).replace(/,00$|\.00$/, ''));
  }
}
