import type { Page, Locator } from '@playwright/test';

/**
 * Base Page Object Model class.
 * All page objects should extend this class for common functionality.
 */
export abstract class BasePage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Navigate to a URL path.
   * Protected method for use by subclasses in their specific goto methods.
   * @param path - The URL path to navigate to (e.g., '/accounts')
   */
  protected async navigateTo(path: string): Promise<void> {
    await this.page.goto(path);
    await this.waitForPageLoad();
  }

  /**
   * Wait for page to fully load (DOM content loaded).
   * Note: We use 'domcontentloaded' instead of 'networkidle' for better performance.
   * For specific elements, prefer explicit waits (toBeVisible, etc.).
   */
  async waitForPageLoad(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded');
  }

  /**
   * Get a locator by data-testid attribute.
   * Uses Playwright's built-in getByTestId for proper escaping.
   * @param testId - The data-testid value
   */
  getByTestId(testId: string): Locator {
    return this.page.getByTestId(testId);
  }

  /**
   * Wait for an element to be visible.
   * @param locator - The element locator
   * @param timeout - Optional timeout in milliseconds
   */
  async waitForVisible(locator: Locator, timeout?: number): Promise<void> {
    await locator.waitFor({ state: 'visible', timeout });
  }

  /**
   * Wait for navigation to a URL matching the pattern.
   * @param urlPattern - URL string or regex pattern
   */
  async waitForNavigation(urlPattern: string | RegExp): Promise<void> {
    await this.page.waitForURL(urlPattern);
  }

  /**
   * Format a number as Indonesian currency string (without currency symbol).
   * @param amount - Number to format
   * @returns Formatted string (e.g., "1.500.000")
   */
  protected formatCurrency(amount: number): string {
    return new Intl.NumberFormat('id-ID').format(amount);
  }

  /**
   * Parse a currency string back to a number.
   * Handles both IDR format (dot=thousands, comma=decimal: "Rp480.000,00")
   * and USD format (comma=thousands, dot=decimal: "$2,500.00").
   * @param text - Currency string to parse
   * @returns Parsed number (0 if parsing fails)
   */
  protected parseCurrency(text: string): number {
    // Strip currency symbols and whitespace, keep digits, dots, commas, minus
    let cleaned = text.replace(/[^0-9.,\-]/g, '');
    if (!cleaned) return 0;

    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');

    if (lastComma > lastDot) {
      // IDR format: dot = thousands separator, comma = decimal
      // "480.000,00" → "480000.00"
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (lastComma === -1 && /^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      // Whole IDR amount with the zero fraction trimmed: "Rp47.715.229" → "47715229"
      cleaned = cleaned.replace(/\./g, '');
    } else if (lastDot > lastComma) {
      // USD format: comma = thousands separator, dot = decimal
      // "2,500.00" → "2500.00"
      cleaned = cleaned.replace(/,/g, '');
    }

    const parsed = Number(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }
}
