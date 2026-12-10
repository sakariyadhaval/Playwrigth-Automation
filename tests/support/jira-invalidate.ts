import * as fs from 'fs';
import * as path from 'path';
import { chromium, expect, type Page } from '@playwright/test';
import * as E from './elements';
import { signInIfRedirected } from './smartcard-login';

const FIX_VERSION = 'BS - CUSTENBL-CRM Release';

/** Jira links recorded in run-logs/jira-links.csv at or after `since` (ISO time), de-duplicated in order. */
export function readJiraLinksSince(since: string, csvPath = path.resolve('run-logs', 'jira-links.csv')): string[] {
  if (!fs.existsSync(csvPath)) return [];
  const links = new Set<string>();
  for (const line of fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).slice(1)) {
    const timestamp = line.split(',', 1)[0];
    const href = line.slice(line.lastIndexOf(',') + 1).trim();
    if (timestamp >= since && /\/browse\//.test(href)) links.add(href);
  }
  return [...links];
}

// A parent ticket needs a Fix Version before it can be invalidated.
async function setFixVersion(page: Page, ticket: string) {
  const value = page.locator(E.JIRA_FIX_VERSION_VALUE).first();
  if ((await value.innerText()).includes('CUSTENBL-CRM Release')) return;
  await value.hover();
  // The "Click to edit" value can intercept the pencil click, so fall back to clicking the value itself.
  await page.locator(E.JIRA_FIX_VERSION_PENCIL).first().click({ timeout: 5_000 }).catch(() => value.click());
  const input = page.locator(E.JIRA_FIX_VERSION_INPUT).first();
  await input.click();
  await input.pressSequentially('CUSTENBL-CRM');
  // The matching release is highlighted in the suggestion list, so Enter selects it.
  await expect(page.getByText('CUSTENBL-CRM Release').filter({ visible: true }).first()).toBeVisible();
  await input.press('Enter');
  const save = page.locator(E.JIRA_INLINE_EDIT_SAVE).first();
  if (await save.isVisible({ timeout: 3_000 }).catch(() => false)) await save.click();
  else await page.keyboard.press('Enter');
  await expect(value, `${ticket} Fix Version/s is ${FIX_VERSION}`).toContainText('CUSTENBL-CRM Release');
}

/** Invalidates one ticket and returns the absolute link of its parent ticket, if it has one. */
async function invalidateTicket(page: Page, link: string, isParent: boolean): Promise<string | undefined> {
  const ticket = link.split('/browse/')[1];
  await page.goto(link);
  await signInIfRedirected(page);
  // Sign-in without a saved PIN is completed by hand, so allow time for it.
  const statusButton = page.locator(E.JIRA_STATUS_BUTTON);
  await expect(statusButton, `${ticket} issue page is open`).toBeVisible({ timeout: 5 * 60 * 1000 });
  const parentHref = await page.locator(E.JIRA_PARENT_LINK).getAttribute('href', { timeout: 2_000 }).catch(() => null);
  const parentLink = parentHref ? new URL(parentHref, page.url()).toString() : undefined;
  const current = ((await statusButton.innerText()) ?? '').trim();
  if (/invalid/i.test(current)) {
    console.log(`${ticket} is already ${current}`);
    return parentLink;
  }
  if (isParent) await setFixVersion(page, ticket);
  // Jira refreshes the issue after an inline edit, which can swallow the first click on the status menu.
  const invalidate = page.locator(E.jiraTransition('Invalidate')).filter({ visible: true }).first();
  await expect(async () => {
    if (!(await invalidate.isVisible())) await statusButton.click();
    await expect(invalidate).toBeVisible({ timeout: 3_000 });
  }, `${ticket} status menu offers Invalidate`).toPass({ timeout: 30_000 });
  await invalidate.click();
  // The transition may ask for details first; submit its dialog when one appears.
  const dialogSubmit = page.locator('#issue-workflow-transition-submit');
  if (await dialogSubmit.isVisible({ timeout: 3_000 }).catch(() => false)) await dialogSubmit.click();
  await expect(statusButton, `${ticket} status is Invalid`).toHaveText(/invalid/i);
  console.log(`${ticket} changed from ${current} to Invalid`);
  return parentLink;
}

/**
 * Moves each Jira ticket from Not Started to Invalid. Parent tickets seen on the child pages are invalidated last,
 * once every child is done, after their Fix Version/s is set to the CUSTENBL-CRM release.
 */
export async function invalidateJiraTickets(links: string[]): Promise<void> {
  if (links.length === 0) return;
  console.log(`Invalidating ${links.length} Jira ticket(s)`);
  const browser = await chromium.launch({
    channel: process.env.BROWSER === 'chromium' ? undefined : process.env.BROWSER === 'edge' ? 'msedge' : 'chrome',
    headless: false,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({ viewport: null });
  // The first ticket tab stays open after sign-in; every other ticket opens in a new tab of the same session.
  const firstPage = await context.newPage();
  const parents = new Set<string>();
  let opened = 0;
  const run = async (link: string, isParent: boolean) => {
    const page = opened++ === 0 ? firstPage : await context.newPage();
    page.setDefaultTimeout(30_000);
    const ticket = link.split('/browse/')[1];
    try {
      const parentLink = await invalidateTicket(page, link, isParent);
      if (parentLink && !links.includes(parentLink)) parents.add(parentLink);
    } catch (error) {
      await page.screenshot({ path: path.resolve('run-logs', `jira-${ticket}.png`) }).catch(() => undefined);
      console.log(`${ticket} could not be invalidated: ${error}`);
    }
  };
  try {
    for (const link of links) await run(link, false);
    if (parents.size > 0) console.log(`Invalidating ${parents.size} parent ticket(s)`);
    for (const parent of parents) await run(parent, true);
  } finally {
    await browser.close();
  }
}
