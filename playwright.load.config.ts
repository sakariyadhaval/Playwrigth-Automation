import { defineConfig } from '@playwright/test';
import { config } from './tests/support/config';

// Separate from playwright.config.ts so normal runs and run-all.ps1 never pick up load-tests/.
export default defineConfig({
  testDir: './load-tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60 * 60 * 1000,
  expect: { timeout: 60_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL ?? config.baseUrl,
    headless: process.env.HEADLESS !== 'false',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [{ name: 'chromium', use: { channel: process.env.BROWSER === 'edge' ? 'msedge' : 'chrome' } }],
});
