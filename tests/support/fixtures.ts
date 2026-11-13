import { test as base, expect, BrowserContext, Page } from '@playwright/test';
import * as path from 'path';
import { attachJiraLinkTable } from './helpers';
import { config, VIDEO_SIZE } from './config';

// The first navigation to BaseCamp intermittently fails or is interrupted by sign-in redirects; retrying succeeds.
function retryTransientGoto(page: Page) {
  const goto = page.goto.bind(page);
  page.goto = (async (url: string, options?: Parameters<typeof goto>[1]) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await goto(url, options);
      } catch (error) {
        const message = String(error);
        const transient =
          message.includes('ERR_UNEXPECTED') ||
          message.includes('chrome-error://chromewebdata') ||
          message.includes('is interrupted by another navigation');
        if (attempt >= 3 || !transient) throw error;
        // An interrupting navigation is usually the sign-in redirect landing on the requested page: let it settle first.
        if (message.includes('is interrupted by another navigation')) {
          await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => undefined);
          if (!page.url().startsWith('chrome-error') && page.url().startsWith(new URL(url, page.url()).origin)) return null;
        }
      }
    }
  }) as typeof page.goto;
}

// PrimeNG <p-dialog> hosts have a zero-height box (content is position:fixed), so Playwright reports open dialogs as hidden.
async function patchBaseCampContext(context: BrowserContext) {
  await context.addInitScript(() => {
    // New PrimeNG checkboxes no longer expose aria-checked; mirror the real input state so existing assertions keep working.
    const syncChecked = () =>
      document.querySelectorAll<HTMLInputElement>('input.p-checkbox-input').forEach((input) => {
        const value = String(input.checked);
        if (input.getAttribute('aria-checked') !== value) input.setAttribute('aria-checked', value);
      });
    document.addEventListener('DOMContentLoaded', () => {
      syncChecked();
      new MutationObserver(syncChecked).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'disabled'],
      });
      document.addEventListener('change', syncChecked, true);
      document.addEventListener('click', () => setTimeout(syncChecked, 0), true);
    });
  });
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'p-dialog{display:block;min-height:1px}';
      document.head.appendChild(style);
    });
  });
}

export const test = base.extend<{ jiraLinkReport: void }>({
  jiraLinkReport: [
    async ({}, use) => {
      await use();
      attachJiraLinkTable();
    },
    { auto: true },
  ],
  page: async ({ page }, use) => {
    retryTransientGoto(page);
    await use(page);
  },
  context: async ({ context }, use) => {
    await patchBaseCampContext(context);
    await use(context);
  },
});

// All tests in the worker share one browser window and context; each test gets its own tab.
// Playwright's recordVideo captures at the requested size (page.screencast is capped at 800px and looks blurry),
// and a video is finished when its page closes, so a per-test tab gives one sharp video per test.
export const sharedBrowserTest = test.extend<object, { sharedContext: BrowserContext }>({
  sharedContext: [
    async ({ browser }, use, workerInfo) => {
      const context = await browser.newContext({
        viewport: null,
        baseURL: process.env.BASE_URL ?? config.baseUrl,
        recordVideo: { dir: path.join(workerInfo.project.outputDir, `.shared-video-${workerInfo.workerIndex}`), size: VIDEO_SIZE },
      });
      await patchBaseCampContext(context);
      // Anchor tab keeps the window open while per-test tabs open and close.
      await context.newPage();
      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],
  page: async ({ sharedContext }, use, testInfo) => {
    const page = await sharedContext.newPage();
    retryTransientGoto(page);
    await use(page);
    const failed = testInfo.status !== testInfo.expectedStatus;
    const screenshot = failed ? await page.screenshot().catch(() => undefined) : undefined;
    const video = page.video();
    await page.close();
    if (screenshot) await testInfo.attach('screenshot', { body: screenshot, contentType: 'image/png' });
    if (video) await testInfo.attach('video', { path: await video.path(), contentType: 'video/webm' });
  },
});

export { expect };
