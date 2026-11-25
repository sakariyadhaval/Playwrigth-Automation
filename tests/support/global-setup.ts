import { chromium, type FullConfig } from '@playwright/test';
import { existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import { authStatePath, config } from './config';

// Signs in to Entra ID once (email + smart-card certificate) and saves the session so every test starts authenticated.
export default async function globalSetup(_: FullConfig): Promise<void> {
  if (!authStatePath) return;
  const appHost = new URL(config.baseUrl).host;
  const browser = await chromium.launch({
    channel: process.env.BROWSER === 'chromium' ? undefined : process.env.BROWSER === 'edge' ? 'msedge' : 'chrome',
    headless: false,
  });
  const context = await browser.newContext({ storageState: existsSync(authStatePath) ? authStatePath : undefined });
  const page = await context.newPage();
  await page.goto(config.baseUrl);
  await page.waitForURL((url) => url.host === appHost && !url.hash.includes('code='), { timeout: 5 * 60 * 1000 });
  await page.waitForLoadState('load');
  mkdirSync(dirname(authStatePath), { recursive: true });
  await context.storageState({ path: authStatePath });
  await browser.close();
}
