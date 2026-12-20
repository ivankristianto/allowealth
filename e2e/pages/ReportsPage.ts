import { BasePage } from './BasePage';

/**
 * Page Object Model for the Reports page (/reports).
 */
export class ReportsPage extends BasePage {
  async goto(): Promise<void> {
    await this.navigateTo('/reports');
  }

  /** The visible summary strip carries the exact amount in its title at every width. */
  async getTotalExpenses(): Promise<number> {
    const text = await this.page
      .locator('[data-summary-cards] [data-summary-item="expenses"]:visible [data-summary-value]')
      .getAttribute('title');
    return this.parseCurrency(text || '0');
  }
}
