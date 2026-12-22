import { test as base, expect, Browser, BrowserContext, Page, TestInfo, WorkerInfo } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { attachJiraLinkTable } from './helpers';
import { authStatePath, config, environmentName, MAXIMIZED, VIDEO_SIZE } from './config';
import { WizardPage } from './pages/wizard-page';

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
          const origin = new URL(url, page.url()).origin;
          const landed = await page
            .waitForURL((u) => u.origin === origin, { waitUntil: 'load', timeout: 30_000 })
            .then(() => true)
            .catch(() => false);
          if (landed) return null;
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

async function attachFailureEvidence(page: Page, testInfo: TestInfo) {
  const failed = testInfo.status !== testInfo.expectedStatus;
  const screenshot = failed ? await page.screenshot().catch(() => undefined) : undefined;
  const video = page.video();
  await page.close();
  if (screenshot) await testInfo.attach('screenshot', { body: screenshot, contentType: 'image/png' });
  if (video) await testInfo.attach('video', { path: await video.path(), contentType: 'video/webm' });
}

type SharedContextFn = (args: { browser: Browser }, use: (context: BrowserContext) => Promise<void>, workerInfo: WorkerInfo) => Promise<void>;

// All tests in the worker share one browser window and context; each test gets its own tab.
// Playwright's recordVideo captures at the requested size (page.screencast is capped at 800px and looks blurry),
// and a video is finished when its page closes, so a per-test tab gives one sharp video per test.
// The cloud build needs an interactive Entra ID sign-in, so every test reuses one signed-in window instead of opening its own.
const useSharedWindow = environmentName === 'cloud';

const sharedContextFixture: [SharedContextFn, { scope: 'worker' }] = [
  async ({ browser }, use, workerInfo) => {
    const context = await browser.newContext({
      viewport: MAXIMIZED ? null : VIDEO_SIZE,
      baseURL: process.env.BASE_URL ?? config.baseUrl,
      storageState: authStatePath,
      recordVideo: { dir: path.join(workerInfo.project.outputDir, `.shared-video-${workerInfo.workerIndex}`), size: VIDEO_SIZE },
    });
    await patchBaseCampContext(context);
    // Anchor tab keeps the window open while per-test tabs open and close.
    const anchor = await context.newPage();
    await anchor.setContent(
      '<title>Playwright session</title><body style="font-family:sans-serif;text-align:center;margin-top:20vh;color:#555">' +
        '<h2>Playwright test session</h2><p>This tab keeps the browser window open. Tests run in the other tabs.</p></body>',
    );
    await use(context);
    await context.close();
  },
  { scope: 'worker' as const },
];

// The header's info icon shows the BaseCamp version (e.g. "v6.12"); the Extent report's Environment card reads it from run-logs/app-version.txt.
async function recordAppVersion(page: Page) {
  const file = path.resolve('run-logs', 'app-version.txt');
  const startedAt = Date.parse(process.env.RUN_STARTED_AT ?? '') || 0;
  try {
    if (fs.statSync(file).mtimeMs >= startedAt) return;
  } catch {
    // Not recorded yet in this run.
  }
  try {
    if (!new URL(page.url()).origin.includes('basecamp')) return;
    // The nav menu holding the version, located by the XPath supplied for the app header.
    const menu = page.locator('xpath=//*[@id="main_nav"]/ul/li[2]/ul');
    const raw = (await menu.textContent({ timeout: 5_000 })) ?? '';
    const text = raw.match(/v\d+(\.\d+)+/)?.[0] ?? '';
    if (text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
  } catch {
    // The version is informational only; never fail a test over it.
  }
}

export const test = base.extend<{ jiraLinkReport: void; wizard: WizardPage }, { sharedContext: BrowserContext }>({
  wizard: async ({ page }, use) => {
    await use(new WizardPage(page));
  },
  jiraLinkReport: [
    async ({}, use) => {
      await use();
      attachJiraLinkTable();
    },
    { auto: true },
  ],
  sharedContext: sharedContextFixture,
  // Outside the cloud the fixtures must not even request sharedContext: an idle shared window records video all run and takes minutes to save on close.
  page: useSharedWindow
    ? async ({ sharedContext }, use, testInfo) => {
        const tab = await sharedContext.newPage();
        retryTransientGoto(tab);
        await use(tab);
        await recordAppVersion(tab);
        await attachFailureEvidence(tab, testInfo);
      }
    : async ({ page }, use) => {
        retryTransientGoto(page);
        await use(page);
        await recordAppVersion(page);
      },
  context: useSharedWindow
    ? async ({ sharedContext }, use) => {
        await use(sharedContext);
      }
    : async ({ context }, use) => {
        await patchBaseCampContext(context);
        await use(context);
      },
});

// Always uses the shared window, whatever the environment.
export const sharedBrowserTest = test.extend<object>({
  page: async ({ sharedContext }, use, testInfo) => {
    const page = await sharedContext.newPage();
    retryTransientGoto(page);
    await use(page);
    await attachFailureEvidence(page, testInfo);
  },
});

export { expect };
