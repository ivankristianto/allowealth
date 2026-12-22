import { defineConfig, devices } from '@playwright/test';
import { DATABASE_NAMES, DATABASE_URLS } from './check-target';

export default defineConfig({
  testDir: '.',
  globalSetup: './announce-exceptions.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  workers: 2,
  reporter: 'list',
  outputDir: '../../test-results/previous-release',
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    timezoneId: 'UTC',
    navigationTimeout: 15_000,
    screenshot: 'only-on-failure',
  },
  projects: DATABASE_NAMES.map((name) => ({ name, use: { baseURL: DATABASE_URLS[name] } })),
});
