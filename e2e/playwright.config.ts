import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { E2E_BASE_URL, E2E_PORT } from './helpers/server-url';

// @TODO: P2 - Consider adding Firefox/WebKit projects for cross-browser testing
// The app mixes UTC and local dates (#428). Pin the runner, the dev server it spawns and the
// browser to one zone so a run near midnight or on the 1st can't land them on different days.
process.env.TZ = 'UTC';

// Tests run against the production build by default, as Docker serves it, so build-time CSP
// and adapter regressions show up. E2E_SERVER=dev runs against `astro dev` for a faster loop.
const useDevServer = process.env.E2E_SERVER === 'dev';

const serverEnv = {
  // Auth rate limits and Turnstile are on unless NODE_ENV opts out.
  NODE_ENV: 'development',
  // Set explicitly: the built server falls back to db/.dev.db, which may hold real data
  DATABASE_URL: 'db/.e2e.db',
  PORT: String(E2E_PORT),
  SIGNUP_MODE: 'public',
  AUTH_MFA_REQUIRED_GENERATION: '',
  E2E_USER_EMAIL: 'demo@example.com',
  E2E_USER_PASSWORD: 'demo123456789',
  // Tests that change a user's email trigger a send; never deliver real mail from E2E.
  EMAIL_PROVIDER: 'console',
};

const devServer = {
  // Astro 7 backgrounds `astro dev` when it detects an AI agent, and Playwright
  // treats the exited launcher as a failed server. --ignore-lock keeps it in the foreground.
  command: 'bun run dev --ignore-lock',
  timeout: 120 * 1000,
  env: { ...serverEnv, DEV_HOST: 'localhost' },
};

const buildServer = {
  command: 'bun run build && bun --bun ./dist/server/entry.mjs',
  // Playwright starts the server in this file's folder; the build and DATABASE_URL are root-relative
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  timeout: 300 * 1000,
  env: { ...serverEnv, HOST: 'localhost', PUBLIC_URL: E2E_BASE_URL },
};

/**
 * Playwright configuration for E2E testing.
 *
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Use 1 worker to prevent database race conditions between parallel tests
  // Tests share the same database, so parallel execution causes interference
  workers: 1,
  reporter: [
    ['html', { outputFolder: '../test-results/playwright-report' }],
    ['json', { outputFile: '../test-results/e2e-results.json' }],
  ],

  // Store test artifacts (screenshots, traces) in root test-results
  outputDir: '../test-results/artifacts',

  use: {
    baseURL: E2E_BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    timezoneId: 'UTC',
  },

  webServer: {
    ...(useDevServer ? devServer : buildServer),
    url: E2E_BASE_URL,
    reuseExistingServer: !process.env.CI,
  },

  projects: [
    {
      name: 'setup',
      testMatch: /global-setup\.ts/,
    },
    {
      name: 'chromium',
      testMatch: /\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'e2e/.auth/user.json',
      },
      dependencies: ['setup'],
    },
    {
      name: 'mobile-chrome',
      testMatch: /\.spec\.ts$/,
      // Only the flows whose phone layout differs (sign-in, the add-transaction entry point).
      grep: /@mobile/,
      use: {
        ...devices['Pixel 5'],
        storageState: 'e2e/.auth/user.json',
      },
      dependencies: ['setup'],
    },
  ],
});
