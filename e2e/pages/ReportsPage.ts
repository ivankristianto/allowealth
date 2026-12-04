import { BasePage } from './BasePage';

/**
 * Page Object Model for the Reports page (/reports).
 */
export class ReportsPage extends BasePage {
  async goto(): Promise<void> {
    await this.navigateTo('/reports');
  }

  /** The overview's total expenses, read from the card's exact amount (in the DOM at every width). */
  async getTotalExpenses(): Promise<number> {
    const text = await this.page
      .locator('[data-summary-cards] [data-summary-item="expenses"] [data-stat-value]')
      .textContent();
    return this.parseCurrency(text || '0');
  }
}
