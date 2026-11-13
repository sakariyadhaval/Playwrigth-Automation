import { defineConfig } from '@playwright/test';
import { config, VIDEO_SIZE } from './tests/support/config';

// Replaces BaseTest + testng.xml: BASE_URL overrides base.url, HEADLESS=true runs headless, retries=1 replaces RetryOnceTransformer.
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 5 * 60 * 1000,
  expect: { timeout: 30_000 },
  reporter: [
    ['list'],
    [
      './tests/support/reporting/extent-reporter.ts',
      { outputFolder: 'extent-report', title: 'BaseCamp Automation', reportName: 'BaseCamp Test Execution Report', archive: true, retentionHours: 24 },
    ],
    ['./tests/support/open-report-reporter.ts'],
  ],
  use: {
    baseURL: process.env.BASE_URL ?? config.baseUrl,
    headless: process.env.HEADLESS === 'true',
    viewport: null,
    testIdAttribute: 'data-testid',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    launchOptions: { args: ['--start-maximized'] },
    trace: 'on',
    video: { mode: 'on', size: VIDEO_SIZE },
    screenshot: 'only-on-failure',
  },
  projects: [
    // Playwright's bundled Chromium isn't installed here, so the Chromium engine comes from installed Google Chrome.
    { name: 'chromium', use: { channel: process.env.BROWSER === 'edge' ? 'msedge' : 'chrome' } },
  ],
});
