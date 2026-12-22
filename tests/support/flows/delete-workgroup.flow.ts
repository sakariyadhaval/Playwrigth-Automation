import { expect, Page } from '@playwright/test';
import { appRoute, config } from '../config';
import * as E from '../elements';
import type { DeleteTaskProfile } from '../data/delete-profiles';
import {
  clickProcessRequest,
  describeTasks,
  readTaskTypesAndStatuses,
  TaskList,
  tasksWithStatus,
} from '../helpers';

export interface DeleteFlowHooks {
  afterSubmitted?: () => Promise<void>;
  afterProcessed?: () => Promise<void>;
}

export async function openDeleteRequestTasks(page: Page, workgroupName: string) {
  await page.locator(E.DELETE_WORKGROUP_BUTTON).first().click();
  const deleteDialog = page.locator(E.DELETE_WORKGROUP_DIALOG).first();
  const dialogDescription = "Delete Workgroup dialog is displayed with the 'Are you sure you want to proceed?' prompt";
  await expect(deleteDialog, dialogDescription).toBeVisible();
  await expect(deleteDialog, dialogDescription).toContainText('Are you sure you want to proceed?');
  await page.locator(E.DELETE_WORKGROUP_REASON_INPUT).first().fill('Automation Testing');
  await page.locator(E.DELETE_WORKGROUP_YES_BUTTON).first().click();
  await expect(page.locator(E.DELETE_WORKGROUP_DIALOG)).toHaveCount(0);

  await expect(page).toHaveURL((url) => url.href.includes(config.workgroupsPath) && !url.href.includes('/edit/'));
  const filter = page.locator(E.WORKGROUP_NAME_FILTER).first();
  await expect(filter, 'Delete Workgroup dialog closes and Manage Workgroups page is displayed').toBeVisible();
  await filter.fill(workgroupName);
  await filter.press('Enter');

  const workgroupRow = page
    .locator(`${E.MANAGE_WORKGROUPS_TABLE}//tbody/tr[td[normalize-space()='${workgroupName}']]`)
    .first();
  await expect(workgroupRow).toBeVisible();
  const pendingStatus = ((await workgroupRow.locator('td').nth(2).textContent()) ?? '').trim();
  expect(
    pendingStatus,
    `Manage Workgroups shows deleted workgroup ${workgroupName} with Pending Status Open (actual: '${pendingStatus}')`,
  ).toBe('Open');

  await workgroupRow.locator(E.linkOrButtonText('Select')).click();
  await page.locator(E.GO_TO_REQUEST_BUTTON).first().click();
  await expect(page).toHaveURL(appRoute(/\/request\/edit\//));

  const associatedTasksTab = page.locator(E.ASSOCIATED_TASKS_TAB).first();
  await associatedTasksTab.click();
  await expect(associatedTasksTab).toHaveAttribute('aria-selected', 'true');
}

export async function deleteWorkgroupAndProcessRequest(
  page: Page,
  workgroupName: string,
  profile: DeleteTaskProfile,
  hooks: DeleteFlowHooks = {},
): Promise<number> {
  await openDeleteRequestTasks(page, workgroupName);

  const expectedTaskTypes = profile.submittedTaskTypes;
  await expect
    .poll(async () => (await readTaskTypesAndStatuses(page)).types.length)
    .toBe(expectedTaskTypes.length);
  const submitted = await readTaskTypesAndStatuses(page);
  expect([...submitted.types].sort(), profile.submittedDescription).toEqual([...expectedTaskTypes].sort());
  expect(submitted.statuses.every((status) => status === 'Submitted'), profile.submittedDescription).toBe(true);
  await hooks.afterSubmitted?.();

  await clickProcessRequest(page);
  const deleteProcessedAt = Date.now();
  const expectedAssigned = [...profile.assignedTaskTypes].sort();
  const expectedComplete = [...profile.completeTaskTypes].sort();
  let lastSeen: TaskList = { types: [], statuses: [] };
  let processedAsExpected: boolean;
  try {
    await expect
      .poll(
        async () => {
          lastSeen = await readTaskTypesAndStatuses(page);
          return {
            assigned: tasksWithStatus(lastSeen, 'Assigned'),
            complete: tasksWithStatus(lastSeen, 'Complete'),
          };
        },
        { timeout: 30_000 },
      )
      .toEqual({ assigned: expectedAssigned, complete: expectedComplete });
    processedAsExpected = true;
  } catch {
    processedAsExpected = false;
  }
  expect(processedAsExpected, `${profile.processedDescription} (actual: ${describeTasks(lastSeen)})`).toBe(true);
  await hooks.afterProcessed?.();
  return deleteProcessedAt;
}
