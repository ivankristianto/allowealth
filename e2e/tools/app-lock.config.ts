import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'app-lock.spec.ts',
  workers: 1,
  timeout: 90_000,
  reporter: 'list',
  outputDir: '../../test-results/app-lock',
  use: {
    baseURL: 'http://localhost:4386',
    channel: 'chrome',
    reducedMotion: 'reduce',
  },
});
