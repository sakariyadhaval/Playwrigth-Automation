import { defineConfig } from '@playwright/test';
import baseConfig from '../playwright.config';

// Extends the main suite config (headed Chrome, shared fixtures, Extent report) with this folder's specs.
// Reporter paths are resolved from this file's folder, so they point back to the shared reporters.
export default defineConfig({
  ...baseConfig,
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results',
  timeout: 60 * 60 * 1000,
  reporter: process.argv.includes('--list')
    ? [['list']]
    : [
        ['list'],
        [
          '../tests/support/reporting/extent-reporter.ts',
          { outputFolder: 'extent-report', title: 'BaseCamp Agentic Validation', reportName: 'Agentic Data-Quality Report', archive: true, retentionHours: 24 },
        ],
        ['../tests/support/open-report-reporter.ts'],
      ],
});
