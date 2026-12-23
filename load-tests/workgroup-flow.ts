import * as fs from 'fs';
import * as path from 'path';
import { expect, Page } from '@playwright/test';
import { appRoute, config } from '../tests/support/config';
import * as E from '../tests/support/elements';
import { clickResiliently } from '../tests/support/helpers';
import { MEMBER } from '../tests/support/member-account';

export const STEP_TIMEOUT_MS = 120_000;
export const BARRIER_TIMEOUT_MS = Number(process.env.BARRIER_TIMEOUT_MS ?? 5 * 60 * 1000);
export const BARRIER_POINTS = ['Home page load', 'Submit workgroup', 'Process Request'];

export type Timed = <T>(step: string, fn: () => Promise<T>) => Promise<T>;

// Releases all waiting users together; users that fail leave so the rest are not blocked.
export class Barrier {
  private waiting = new Map<number, () => void>();
  private arrived = new Set<number>();
  private left = new Set<number>();
  private parties: number;
  private enabled: boolean;

  constructor(parties: number, enabled = true) {
    this.parties = parties;
    this.enabled = enabled;
  }

  arrive(user: number): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    this.arrived.add(user);
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(user);
        resolve();
      }, BARRIER_TIMEOUT_MS);
      this.waiting.set(user, () => {
        clearTimeout(timer);
        resolve();
      });
      this.release();
    });
  }

  leave(user: number) {
    if (this.arrived.has(user) || this.left.has(user)) return;
    this.left.add(user);
    this.parties--;
    this.release();
  }

  private release() {
    if (this.parties > 0 && this.waiting.size >= this.parties) {
      const resolvers = [...this.waiting.values()];
      this.waiting.clear();
      resolvers.forEach((resolve) => resolve());
    }
  }
}

export interface Barriers {
  start: Barrier;
  submit: Barrier;
  process: Barrier;
}

export const createBarriers = (users: number, enabled = true): Barriers => ({
  start: new Barrier(users, enabled),
  submit: new Barrier(users, enabled),
  process: new Barrier(users, enabled),
});

export interface FlowHooks {
  onSubmitRetry?: (attempt: number, reason: string) => void;
}

// eslint-disable-next-line no-control-regex
export const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '');

export function recordApiCalls(page: Page, onCall: (key: string, durationMs: number, status: number) => void) {
  const startedAt = new WeakMap<object, number>();
  page.on('request', (request) => startedAt.set(request, performance.now()));
  // responseEnd is only known once the body has finished, so measure on requestfinished.
  page.on('requestfinished', async (request) => {
    if (!['xhr', 'fetch'].includes(request.resourceType())) return;
    const response = await request.response();
    if (!response) return;
    const timing = request.timing().responseEnd;
    const duration = timing >= 0 ? timing : performance.now() - (startedAt.get(request) ?? performance.now());
    const pathname = new URL(response.url()).pathname
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
      .replace(/\d+/g, ':n');
    onCall(`${request.method()} ${pathname}`, duration, response.status());
  });
}

// Captures what the user was looking at when the flow failed.
export async function describeFailure(page: Page, user: number): Promise<string> {
  const dir = path.join(process.cwd(), 'load-results', 'failures');
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `user-${user}.png`) }).catch(() => undefined);
  const messages = await page
    .locator('.p-toast-message, [role=alert], .p-dialog:visible, .alert')
    .allInnerTexts()
    .catch(() => [] as string[]);
  const heading = await page.locator('h1, h2, h3').first().innerText().catch(() => '');
  const text = messages.map((m) => m.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
  return `url=${page.url()} heading='${heading.trim()}' messages='${text}'`;
}

// PrimeNG dialog hosts have a zero-height box, so Playwright would otherwise report open dialogs as hidden.
export async function prepareLoadPage(page: Page) {
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  page.setDefaultNavigationTimeout(STEP_TIMEOUT_MS);
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'p-dialog{display:block;min-height:1px}';
      document.head.appendChild(style);
    });
  });
}

async function clickSubmit(page: Page) {
  const yes = page.locator(E.MEMBERS_CONFIRMATION_YES_BUTTON).first();
  const submit = page.locator(E.REVIEW_SUBMIT_BUTTON);
  for (let attempt = 1; ; attempt++) {
    // The one-member confirmation can still be open under load and covers the Submit button.
    if (await yes.isVisible()) await yes.click();
    try {
      await submit.click({ timeout: 15_000 });
      return;
    } catch (error) {
      if (attempt === 5) throw error;
    }
  }
}

// The server can roll back a create under load; retrying (LOAD_SUBMIT_RETRIES, default 0) is reported as a retry.
async function submitWorkgroup(page: Page, workgroupName: string, hooks?: FlowHooks) {
  const maxRetries = Number(process.env.LOAD_SUBMIT_RETRIES ?? 0);
  const heading = page.locator(E.EDIT_WORKGROUP_HEADING).first();
  for (let attempt = 0; ; attempt++) {
    await clickSubmit(page);
    try {
      await expect(heading).toContainText(`a_${workgroupName}`, {
        timeout: attempt < maxRetries ? 30_000 : STEP_TIMEOUT_MS,
      });
      return;
    } catch (error) {
      if (attempt >= maxRetries) throw error;
      hooks?.onSubmitRetry?.(attempt + 1, plain(String(error)).split('\n')[0]);
      await page.waitForTimeout(2_000 + Math.random() * 3_000);
    }
  }
}

export async function runWorkgroupFlow(
  page: Page,
  user: number,
  workgroupName: string,
  barriers: Barriers,
  timed: Timed,
  hooks?: FlowHooks,
) {
  const next = () => page.locator(E.NEXT_BUTTON).first();

  await barriers.start.arrive(user);

  await timed('Home page load', async () => {
    await page.goto(process.env.BASE_URL ?? config.baseUrl);
    await expect(page.locator(E.HOME_BODY)).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await timed('Manage Workgroups load', async () => {
    await page.getByText('Manage Workgroups', { exact: true }).click();
    await expect(page.locator(E.ADD_WORKGROUP_BUTTON).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await timed('New Workgroup page load', async () => {
    await page.locator(E.ADD_WORKGROUP_BUTTON).first().click();
    await expect(page.locator(E.NEW_WORKGROUP_HEADING).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await page.locator(E.WORKGROUP_TYPE_DROPDOWN).click();
  await page.locator(E.workgroupTypeOption('Healthcare Operations')).click();
  await page.locator(E.NOT_APPLICABLE_RADIO).click();
  await page.locator(E.DEFAULT_ENVIRONMENT_DROPDOWN).click();
  await clickResiliently(page, E.environmentOption('GPE'));
  await page.locator(E.CONSULTATION_NO_BUTTON).first().click();
  await expect(page.locator(E.CONSULTATION_NO_BUTTON)).toHaveCount(0);
  await page.locator(E.SECONDARY_ENVIRONMENT_DROPDOWN).click();
  await clickResiliently(page, E.environmentOption('AZEVIP'));
  await page.locator(E.VA_SPONSOR_INPUT).pressSequentially('a');
  await page.locator(E.VA_SPONSOR_DESCRIPTION).fill('Automation Test');
  await page.locator(E.WORKGROUP_NAME_INPUT).fill(workgroupName);
  await page.locator(E.WORKGROUP_DESCRIPTION).fill('Test');
  const subscriptionDropdown = page.locator(E.SUBSCRIPTION_DROPDOWN);
  await subscriptionDropdown.click();
  try {
    await expect(page.locator(E.SUBSCRIPTION_OPTIONS).first()).toBeVisible({ timeout: 5_000 });
  } catch {
    await subscriptionDropdown.click();
  }
  await page.locator(E.subscriptionOption('CDW')).click();

  await timed('Basic Info - Next', async () => {
    await next().click();
    await expect(page.locator(E.CLEARANCES_HEADING).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await page.locator(E.TERMS_CHECKBOX_CLICK_TARGET).click();
  await timed('Clearances - Next', async () => {
    await next().click();
    await expect(page.locator(E.MEMBERS_HEADING).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await page.locator(E.ADD_MEMBER_BUTTON).click();
  await expect(page.locator(E.MEMBER_DIALOG)).toBeVisible();
  await timed('Member account search', async () => {
    await page.locator(E.MEMBER_ACCOUNT_INPUT).pressSequentially(MEMBER.email);
    const option = page.locator(E.MEMBER_ACCOUNT_OPTIONS).filter({ hasText: MEMBER.searchOptionPattern }).first();
    await expect(option).toBeVisible({ timeout: STEP_TIMEOUT_MS });
    await option.click();
  });
  await page.locator(E.MEMBER_POC_CHECKBOX_TARGET).click();
  await clickResiliently(page, E.MEMBER_PUBLISHER_RADIO_TARGET);
  await timed('Member save', async () => {
    await page.locator(E.MEMBER_SAVE_BUTTON).click();
    await expect(page.locator(E.SAVED_MEMBER_ROW).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await timed('Permissioned Resources open', async () => {
    await page.locator(E.PERMISSIONED_RESOURCES_BUTTON).first().click();
    await page.locator(E.CLOUD_RESOURCES_TAB).first().click();
    await expect(page.locator(E.CLOUD_RESOURCE_ENVIRONMENTS)).toHaveCount(3, { timeout: STEP_TIMEOUT_MS });
  });

  await page
    .locator(E.ADD_CLOUD_RESOURCE_INPUTS)
    .nth(0)
    .locator('xpath=./ancestor::p-autocomplete[1]')
    .locator('button')
    .first()
    .click();
  await page.locator(E.resourceTypeOption('Azure Data Lake Storage')).click();
  const dataLakeDialog = page.locator(E.DATA_LAKE_PROD_DIALOG).first();
  await expect(dataLakeDialog).toBeVisible();
  await timed('Add Data Lake resource', async () => {
    // A Save click during the dialog's opening animation can be ignored, so retry until the dialog closes.
    for (let attempt = 1; attempt <= 3; attempt++) {
      await page.locator(E.DATA_LAKE_PROD_SAVE_BUTTON).first().click();
      try {
        await expect(dataLakeDialog).toBeHidden({ timeout: 10_000 });
        break;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
    await expect(page.locator(E.ADDED_PROD_RESOURCE_ROW).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await page.locator(E.ONPREM_RESOURCES_TAB).first().click();
  await page.locator(E.ONPREM_ACTION_SELECT).first().selectOption({ label: 'CreateWorkgroupDatabase' });
  const databaseDialog = page.locator(E.WORKGROUP_DATABASE_DIALOG).first();
  await expect(databaseDialog).toBeVisible();
  await page.locator(E.MAX_DB_SIZE_INPUT).fill('1');
  await timed('Add Workgroup Database', async () => {
    // Same ignored-click risk as the Data Lake dialog, so retry Save until the dialog closes.
    for (let attempt = 1; attempt <= 3; attempt++) {
      await page.locator(E.WORKGROUP_DATABASE_SAVE_BUTTON).first().click();
      try {
        await expect(databaseDialog).toBeHidden({ timeout: 10_000 });
        break;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
    await expect(page.locator(E.ADDED_ONPREM_DATABASE_ROW).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await timed('Permissioned Resources - Next', async () => {
    await next().click();
    await page.locator(E.MEMBERS_CONFIRMATION_YES_BUTTON).first().click();
    await expect(page.locator(`${E.SUPPORTING_DOCUMENTS_HEADING}:visible`).first()).toBeVisible({
      timeout: STEP_TIMEOUT_MS,
    });
  });

  await timed('Supporting Documents - Next', async () => {
    // The stepper always shows "Review Changes", so wait for Submit; the one-member confirmation may also reappear.
    const submit = page.locator(E.REVIEW_SUBMIT_BUTTON);
    const yes = page.locator(E.MEMBERS_CONFIRMATION_YES_BUTTON).first();
    for (let attempt = 1; attempt <= 6; attempt++) {
      if (await submit.isVisible()) return;
      if (await yes.isVisible()) await yes.click();
      else await next().click({ timeout: 15_000 });
      try {
        await expect(submit).toBeVisible({ timeout: 8_000 });
        return;
      } catch (error) {
        if (attempt === 6) throw error;
      }
    }
  });

  await barriers.submit.arrive(user);
  await timed('Submit workgroup', async () => {
    await submitWorkgroup(page, workgroupName, hooks);
  });

  await timed('Go to Request', async () => {
    await page.locator(E.GO_TO_REQUEST_BUTTON).first().click();
    await expect(page).toHaveURL(appRoute(/\/request\/edit\//), { timeout: STEP_TIMEOUT_MS });
    await expect(page.locator(E.REQUEST_DETAILS_TAB).first()).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });

  await timed('Associated Tasks load', async () => {
    await page.locator(E.ASSOCIATED_TASKS_TAB).first().click();
    await expect(page.locator(E.ASSOCIATED_TASKS_TABLE).locator('tbody tr')).toHaveCount(7, {
      timeout: STEP_TIMEOUT_MS,
    });
  });

  // Intentionally not serialized like clickProcessRequest, so concurrent processing is exercised.
  await barriers.process.arrive(user);
  await timed('Process Request', async () => {
    await page.locator(E.PROCESS_REQUEST_BUTTON).first().click();
    await expect(page.locator(E.REQUEST_PROCESSED_SUCCESS_TOAST)).toBeVisible({ timeout: STEP_TIMEOUT_MS });
  });
}
