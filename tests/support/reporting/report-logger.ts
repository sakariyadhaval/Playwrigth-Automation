import { expect, test, type Page } from '@playwright/test';
import type { LogLevel } from './report-types';

const PREFIX: Record<LogLevel, string> = {
  info: 'INFO',
  pass: 'PASS',
  warning: 'WARN',
  fail: 'FAIL',
  skip: 'SKIP',
  error: 'ERROR',
};

const ANSI = /\u001b\[[0-9;]*m/g;

// The Extent reporter parses this prefix from stdout and nests the entry under the active test.step.
function log(level: LogLevel, message: string) {
  console.log(`[${PREFIX[level]}] ${message}`);
  test.info().annotations.push({ type: level, description: message });
}

function annotate(type: string, values: string[]) {
  for (const description of values) test.info().annotations.push({ type, description });
}

/** ExtentTest-style API: report.info(), report.pass(), report.screenshot(), report.author(), ... */
export const report = {
  /** Test case ID shown next to the test name (e.g. a Jira / ALM key). */
  testCase: (id: string) => annotate('testcase', [id]),
  /** Same as the `annotation: { type: 'description' }` test detail. */
  description: (text: string) => annotate('description', [text]),

  /** Named step reported as PASS/FAIL with its duration and assertion count. */
  step: <T>(title: string, body: () => Promise<T> | T) => test.step(title, async () => body()),
  /** Step reported as SKIP with a reason. Inside a running step use `test.step(title, async (step) => step.skip(cond, reason))`. */
  skipStep: (title: string, reason: string) => test.step(title, async (step) => step.skip(true, reason)),

  /**
   * Runs an assertion and logs a business-readable PASS or FAIL line.
   * With `soft: true` a failure is recorded but the test continues (like TestNG SoftAssert).
   */
  async verify(description: string, assertion: () => Promise<unknown> | unknown, options: { soft?: boolean } = {}) {
    try {
      await assertion();
      log('pass', `Verified: ${description}`);
    } catch (error) {
      const reason = String((error as Error)?.message ?? error).split('\n').find((l) => l.trim()) ?? '';
      log('fail', `Verification failed: ${description} — ${reason.replace(ANSI, '')}`);
      if (!options.soft) throw error;
      expect.soft(false, `Soft verification failed: ${description}`).toBe(true);
    }
  },

  info: (message: string) => log('info', message),
  pass: (message: string) => log('pass', message),
  warning: (message: string) => log('warning', message),
  /** Records a failure entry only; use expect() to actually fail the test. */
  fail: (message: string) => log('fail', message),
  skip: (message: string) => log('skip', message),

  author: (...names: string[]) => annotate('author', names),
  category: (...names: string[]) => annotate('category', names),
  device: (...names: string[]) => annotate('device', names),

  async screenshot(page: Page, name = 'Screenshot', fullPage = false) {
    await test.info().attach(name, { body: await page.screenshot({ fullPage }), contentType: 'image/png' });
  },
  async attachText(name: string, text: string) {
    await test.info().attach(name, { body: text, contentType: 'text/plain' });
  },
  async attachJson(name: string, data: unknown) {
    await test.info().attach(name, { body: JSON.stringify(data, null, 2), contentType: 'application/json' });
  },
};
