import { BasePage } from './BasePage';

/**
 * Page Object Model for the Dashboard page (/).
 * Displays financial summary including expenses and income.
 */
export class DashboardPage extends BasePage {
  // Locators
  private readonly totalExpenses = '[data-testid="dashboard-total-expenses"]';
  /**
   * Navigate to the dashboard page.
   */
  async gotoDashboard(): Promise<void> {
    await this.navigateTo('/dashboard');
  }

  async getTotalExpenses(): Promise<number> {
    const text = await this.page.locator(this.totalExpenses).textContent();
    return this.parseCurrency(text || '0');
  }
}
