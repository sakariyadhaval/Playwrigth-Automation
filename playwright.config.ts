import { defineConfig } from '@playwright/test';
import { authStatePath, config, MAXIMIZED, VIDEO_SIZE } from './tests/support/config';

// Replaces BaseTest + testng.xml: BASE_URL overrides base.url, HEADLESS=true runs headless, retries=1 replaces RetryOnceTransformer.
// Workers inherit the run start time, which global teardown uses to find this run's Jira links.
process.env.RUN_STARTED_AT ??= new Date().toISOString();
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 5 * 60 * 1000,
  expect: { timeout: 30_000 },
  reporter: process.argv.includes('--list')
    ? [['list']]
    : [
        ['list'],
        [
          './tests/support/reporting/extent-reporter.ts',
          { outputFolder: 'extent-report', title: 'BaseCamp Automation', reportName: 'BaseCamp Test Execution Report', archive: true, retentionHours: 24 },
        ],
        ['./tests/support/open-report-reporter.ts'],
      ],
  globalSetup: authStatePath ? './tests/support/global-setup.ts' : undefined,
  globalTeardown: './tests/support/global-teardown.ts',
  use: {
    storageState: authStatePath,
    baseURL: process.env.BASE_URL ?? config.baseUrl,
    headless: process.env.HEADLESS === 'true',
    // Viewport equals the video size so recordings have no letterbox bars.
    // Maximized by default with the video sized to match the window (MAXIMIZED=false uses a fixed video-size viewport).
    viewport: MAXIMIZED ? null : VIDEO_SIZE,
    testIdAttribute: 'data-testid',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    // The window is sized to the viewport plus browser chrome so no white area appears around the page.
    // SLOW_MO=<ms> delays each browser action, e.g. for demo videos.
    launchOptions: {
      args: MAXIMIZED ? ['--start-maximized'] : [`--window-size=${VIDEO_SIZE.width + 16},${VIDEO_SIZE.height + 90}`, '--window-position=0,0'],
      slowMo: Number(process.env.SLOW_MO) || 0,
    },
    trace: 'retain-on-failure',
    video: { mode: 'on', size: VIDEO_SIZE },
    screenshot: 'only-on-failure',
  },
  projects: [
    // Playwright's bundled Chromium isn't installed here, so the Chromium engine comes from installed Google Chrome.
    { name: 'chromium', use: { channel: process.env.BROWSER === 'chromium' ? undefined : process.env.BROWSER === 'edge' ? 'msedge' : 'chrome' } },
  ],
});
